"""Client IP resolution behind proxies (issue #10) and which requests count against the limit."""

import time
from collections.abc import AsyncGenerator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from starlette.requests import Request

from app.core.config import Settings, settings
from app.core.security import get_client_ip
from app.jobs.queue import MemoryJobQueue
from app.jobs.runner import JobRunner
from app.jobs.store import MemoryJobStore
from app.main import app


def make_request(xff: str | None, socket_ip: str = "10.0.0.1") -> Request:
    headers = [(b"x-forwarded-for", xff.encode())] if xff is not None else []
    return Request({"type": "http", "client": (socket_ip, 1234), "headers": headers})


@pytest.fixture(autouse=True)
def _no_client_ip_header(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "CLIENT_IP_HEADER", None)


@pytest.mark.parametrize(
    ("hops", "xff", "expected"),
    [
        # 0 hops: X-Forwarded-For is ignored entirely; the socket address is used.
        (0, "203.0.113.5", "10.0.0.1"),
        (0, "203.0.113.5, 198.51.100.1", "10.0.0.1"),
        # 1 hop: the entry our single proxy appended (rightmost).
        (1, "203.0.113.5", "203.0.113.5"),
        (1, "1.1.1.1, 203.0.113.5", "203.0.113.5"),
        # 2 hops (Render: Cloudflare edge, then Render's proxy): second from the right.
        (2, "203.0.113.5, 172.68.1.1", "203.0.113.5"),
    ],
)
def test_client_ip_for_hop_counts(
    monkeypatch: pytest.MonkeyPatch, hops: int, xff: str, expected: str
) -> None:
    monkeypatch.setattr(settings, "TRUSTED_PROXY_HOPS", hops)
    assert get_client_ip(make_request(xff)) == expected


@pytest.mark.parametrize("hops", [1, 2])
def test_spoofed_entries_on_the_left_are_ignored(
    monkeypatch: pytest.MonkeyPatch, hops: int
) -> None:
    monkeypatch.setattr(settings, "TRUSTED_PROXY_HOPS", hops)
    real = "203.0.113.5"
    proxies = ["172.68.1.1"] * (hops - 1)
    spoofed = "6.6.6.6, 7.7.7.7"
    xff = ", ".join([spoofed, real, *proxies])
    assert get_client_ip(make_request(xff)) == real


def test_too_few_entries_falls_back_to_socket(monkeypatch: pytest.MonkeyPatch) -> None:
    # With 2 trusted hops a single entry was not written by our proxies (the request
    # skipped them), so it may be forged: never trust it.
    monkeypatch.setattr(settings, "TRUSTED_PROXY_HOPS", 2)
    assert get_client_ip(make_request("6.6.6.6")) == "10.0.0.1"
    assert get_client_ip(make_request("")) == "10.0.0.1"
    assert get_client_ip(make_request(" , ")) == "10.0.0.1"


def test_missing_header_uses_socket(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "TRUSTED_PROXY_HOPS", 2)
    assert get_client_ip(make_request(None, socket_ip="192.0.2.8")) == "192.0.2.8"


def test_proxy_hops_auto_default() -> None:
    assert Settings(_env_file=None, TRUSTED_PROXY_HOPS=None, RENDER=False).proxy_hops() == 0  # type: ignore[call-arg]
    assert Settings(_env_file=None, TRUSTED_PROXY_HOPS=None, RENDER=True).proxy_hops() == 2  # type: ignore[call-arg]
    # An explicit value always wins, including 0 on Render.
    assert Settings(_env_file=None, TRUSTED_PROXY_HOPS=0, RENDER=True).proxy_hops() == 0  # type: ignore[call-arg]
    assert Settings(_env_file=None, TRUSTED_PROXY_HOPS=1, RENDER=False).proxy_hops() == 1  # type: ignore[call-arg]


def test_proxy_hops_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.delenv("TRUSTED_PROXY_HOPS", raising=False)
    assert Settings(_env_file=None).proxy_hops() == 2  # type: ignore[call-arg]
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    assert Settings(_env_file=None).proxy_hops() == 1  # type: ignore[call-arg]


@pytest.mark.parametrize("bad", ["-1", "11"])
def test_proxy_hops_rejects_out_of_range(monkeypatch: pytest.MonkeyPatch, bad: str) -> None:
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", bad)
    with pytest.raises(ValueError):
        Settings(_env_file=None)  # type: ignore[call-arg]


@pytest.fixture
async def limited_app(monkeypatch: pytest.MonkeyPatch) -> AsyncGenerator[FastAPI, None]:
    monkeypatch.setattr(settings, "TRUSTED_PROXY_HOPS", 2)
    monkeypatch.setattr(settings, "RATE_LIMIT_PER_MIN", 3)
    monkeypatch.setattr(settings, "ACCESS_CODE", None)
    store = MemoryJobStore()
    queue = MemoryJobQueue()
    app.state.store = store
    app.state.queue = queue
    app.state.runner = JobRunner(store, queue)
    app.state.is_draining = False
    app.state.startup_time = time.time()
    yield app
    await queue.close()
    await store.close()


def render_xff(client: str, spoof: str | None = None) -> dict[str, str]:
    chain = [spoof] if spoof else []
    return {"x-forwarded-for": ", ".join([*chain, client, "172.68.1.1"])}


async def test_two_visitors_get_separate_buckets(limited_app: FastAPI) -> None:
    transport = ASGITransport(app=limited_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for _ in range(3):
            r = await client.get("/api/jobs/missing-job", headers=render_xff("203.0.113.1"))
            assert r.status_code != 429
            r = await client.post("/api/youtube/info", json={}, headers=render_xff("203.0.113.1"))
            assert r.status_code != 429
        blocked = await client.post("/api/youtube/info", json={}, headers=render_xff("203.0.113.1"))
        assert blocked.status_code == 429
        # A second visitor behind the same proxies is not affected.
        other = await client.post("/api/youtube/info", json={}, headers=render_xff("203.0.113.2"))
        assert other.status_code != 429


async def test_spoofed_header_does_not_buy_a_new_bucket(limited_app: FastAPI) -> None:
    transport = ASGITransport(app=limited_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for i in range(3):
            r = await client.post(
                "/api/youtube/info", json={}, headers=render_xff("203.0.113.9", spoof=f"9.9.9.{i}")
            )
            assert r.status_code != 429
        r = await client.post(
            "/api/youtube/info", json={}, headers=render_xff("203.0.113.9", spoof="9.9.9.99")
        )
        assert r.status_code == 429


async def test_polling_and_sse_do_not_count(limited_app: FastAPI) -> None:
    transport = ASGITransport(app=limited_app)
    headers = render_xff("203.0.113.3")
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for _ in range(10):
            assert (await client.get("/api/jobs/abc", headers=headers)).status_code != 429
            assert (await client.get("/api/jobs/abc/events", headers=headers)).status_code != 429
            assert (await client.get("/api/health", headers=headers)).status_code != 429
            assert (await client.get("/api/limits", headers=headers)).status_code != 429
        # The general budget is still untouched.
        for _ in range(3):
            r = await client.post("/api/youtube/info", json={}, headers=headers)
            assert r.status_code != 429
