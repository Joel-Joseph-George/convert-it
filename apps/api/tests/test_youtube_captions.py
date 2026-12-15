"""YouTube captions/subtitles/chapters (issue #19): parsing, validation and endpoints."""

import json
import time
from collections.abc import AsyncGenerator
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import settings
from app.core.errors import AppError
from app.engines import youtube_captions as yc
from app.jobs.queue import MemoryJobQueue
from app.jobs.store import MemoryJobStore
from app.main import app

URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw"
CAPTION_URL = "https://www.youtube.com/api/timedtext?v=jNQXAC9IVRw&lang=en&fmt=json3"

INFO: dict[str, Any] = {
    "title": "Me at the zoo",
    "duration": 19,
    "subtitles": {
        "en": [
            {"ext": "vtt", "url": "https://www.youtube.com/x"},
            {"ext": "json3", "url": CAPTION_URL, "name": "English"},
        ],
        "live_chat": [{"ext": "json", "url": "https://www.youtube.com/chat"}],
    },
    "automatic_captions": {
        "en-orig": [{"ext": "json3", "url": CAPTION_URL, "name": "English (Original)"}],
        "fr": [{"ext": "json3", "url": "https://evil.example.com/fr", "name": "French"}],
    },
    "chapters": [
        {"start_time": 0, "end_time": 5.5, "title": "Intro"},
        {"start_time": 5.5, "end_time": 19, "title": "Elephants"},
        "junk",
    ],
}

JSON3 = json.dumps(
    {
        "events": [
            {
                "tStartMs": 0,
                "dDurationMs": 4000,
                "segs": [{"utf8": "All right, "}, {"utf8": "so here we are"}],
            },
            {"tStartMs": 1500, "dDurationMs": 50, "aAppend": 1, "segs": [{"utf8": "\n"}]},
            {
                "tStartMs": 3000,
                "dDurationMs": 2000,
                "segs": [{"utf8": "in front of the\nelephants"}],
            },
            {"tStartMs": 6000},
            {"tStartMs": 7000, "segs": [{"utf8": "  cool  "}]},
        ]
    }
).encode()


# ---------- pure functions ----------


def test_parse_json3_clips_overlaps_and_drops_empty() -> None:
    cues = yc.parse_json3(JSON3)
    assert [c["text"] for c in cues] == [
        "All right, so here we are",
        "in front of the elephants",
        "cool",
    ]
    assert cues[0] == {"start": 0.0, "end": 3.0, "text": "All right, so here we are"}
    assert cues[1]["end"] == 5.0
    # No duration given: two seconds.
    assert cues[2] == {"start": 7.0, "end": 9.0, "text": "cool"}


def test_parse_json3_rejects_garbage() -> None:
    with pytest.raises(AppError) as err:
        yc.parse_json3(b"<html>not json</html>")
    assert err.value.code == "CONVERSION_FAILED"
    assert yc.parse_json3(b"[]") == []
    assert yc.parse_json3(b'{"events": "nope"}') == []


def test_parse_json3_caps_cue_count(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(yc, "MAX_CUES", 5)
    events = [
        {"tStartMs": i * 1000, "dDurationMs": 500, "segs": [{"utf8": f"w{i}"}]} for i in range(50)
    ]
    assert len(yc.parse_json3(json.dumps({"events": events}).encode())) == 5


@pytest.mark.parametrize("lang", ["en", "pt-BR", "zh-Hans", "en-orig", "iw", "sr-Latn-RS"])
def test_validate_lang_accepts_codes(lang: str) -> None:
    assert yc.validate_lang(lang) == lang


@pytest.mark.parametrize(
    "lang",
    [
        "",
        "e",
        "english",
        "en US",
        "en;rm -rf /",
        "--exec=id",
        "-o",
        "en/../../etc",
        "en\nfr",
        "$(id)",
        "en'",
        "a" * 40,
        "en-" + "x" * 9,
    ],
)
def test_validate_lang_rejects_anything_else(lang: str) -> None:
    with pytest.raises(AppError) as err:
        yc.validate_lang(lang)
    assert err.value.code == "INVALID_OPTIONS"


def test_summaries_skip_live_chat_and_bad_chapters() -> None:
    tracks = yc.summarize_tracks(INFO)
    assert tracks == [
        {"lang": "en-orig", "name": "English (Original)", "auto": True},
        {"lang": "en", "name": "en", "auto": False},
        {"lang": "fr", "name": "French", "auto": True},
    ]
    assert yc.summarize_chapters(INFO) == [
        {"start": 0.0, "end": 5.5, "title": "Intro"},
        {"start": 5.5, "end": 19.0, "title": "Elephants"},
    ]
    assert yc.summarize_chapters({}) == []


def test_track_cap_keeps_original_auto_captions() -> None:
    fmt = [{"ext": "json3", "url": CAPTION_URL}]
    langs = [f"{a}{b}" for a in "abcdefghijklmnopqrstuvwxyz" for b in "abcdefghijklmnopqrstuvwxyz"]
    info = {
        "subtitles": dict.fromkeys(langs[:400], fmt),
        "automatic_captions": {"zu-orig": fmt, **dict.fromkeys(langs[:150], fmt)},
    }
    tracks = yc.summarize_tracks(info)
    assert len(tracks) == yc.MAX_TRACKS
    assert tracks[0] == {"lang": "zu-orig", "name": "zu-orig", "auto": True}
    assert all(not t["auto"] for t in tracks[1:])


def test_caption_url_only_youtube_https() -> None:
    assert yc._caption_url(INFO, "en", False) == CAPTION_URL
    assert yc._caption_url(INFO, "en-orig", True) == CAPTION_URL
    # The French track points off YouTube: refused rather than fetched (SSRF guard).
    with pytest.raises(AppError) as err:
        yc._caption_url(INFO, "fr", True)
    assert err.value.code == "NO_CAPTIONS"
    # Manual and auto tracks are separate.
    with pytest.raises(AppError):
        yc._caption_url(INFO, "en-orig", False)
    with pytest.raises(AppError):
        yc._caption_url(INFO, "de", False)


# ---------- yt-dlp stand-in ----------


class FakeResponse:
    def __init__(self, data: bytes) -> None:
        self.data = data
        self.read_sizes: list[int] = []

    def read(self, size: int = -1) -> bytes:
        self.read_sizes.append(size)
        return self.data if size < 0 else self.data[:size]

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *_: object) -> None:
        return None


class FakeYDL:
    """Records what yt-dlp is asked to do; never touches the network."""

    calls: list[dict[str, Any]] = []
    payload: bytes = JSON3
    info: dict[str, Any] = INFO
    error: Exception | None = None

    def __init__(self, opts: dict[str, Any]) -> None:
        self.opts = opts

    def __enter__(self) -> "FakeYDL":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def extract_info(self, url: str, download: bool = True) -> dict[str, Any]:
        FakeYDL.calls.append({"extract": url, "download": download, "opts": self.opts})
        if FakeYDL.error:
            raise FakeYDL.error
        return FakeYDL.info

    def urlopen(self, url: str) -> FakeResponse:
        FakeYDL.calls.append({"urlopen": url})
        return FakeResponse(FakeYDL.payload)


@pytest.fixture(autouse=True)
def fake_ytdlp(monkeypatch: pytest.MonkeyPatch) -> None:
    FakeYDL.calls = []
    FakeYDL.payload = JSON3
    FakeYDL.info = INFO
    FakeYDL.error = None
    monkeypatch.setattr("app.engines.youtube_captions.yt_dlp.YoutubeDL", FakeYDL)


@pytest.fixture
async def client(monkeypatch: pytest.MonkeyPatch) -> AsyncGenerator[AsyncClient, None]:
    monkeypatch.setattr(settings, "ENABLE_YOUTUBE", True)
    monkeypatch.setattr(settings, "ACCESS_CODE", None)
    monkeypatch.setattr(settings, "RATE_LIMIT_PER_MIN", 1000)
    store = MemoryJobStore()
    queue = MemoryJobQueue()
    app.state.store = store
    app.state.queue = queue
    app.state.is_draining = False
    app.state.startup_time = time.time()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await queue.close()
    await store.close()


# ---------- endpoints ----------


async def test_captions_lists_tracks_and_chapters(client: AsyncClient) -> None:
    r = await client.post("/api/youtube/captions", json={"url": "youtu.be/jNQXAC9IVRw"})
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == "jNQXAC9IVRw"
    assert body["title"] == "Me at the zoo"
    assert body["durationSec"] == 19
    assert [t["lang"] for t in body["tracks"]] == ["en-orig", "en", "fr"]
    assert body["chapters"][1]["title"] == "Elephants"
    # Only the canonical URL reaches yt-dlp, and nothing is downloaded.
    assert FakeYDL.calls[0]["extract"] == "https://www.youtube.com/watch?v=jNQXAC9IVRw"
    assert FakeYDL.calls[0]["download"] is False
    assert FakeYDL.calls[0]["opts"]["skip_download"] is True


async def test_subtitles_returns_cues(client: AsyncClient) -> None:
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "en"})
    assert r.status_code == 200
    body = r.json()
    assert body["lang"] == "en" and body["auto"] is False
    assert body["cues"][0]["text"] == "All right, so here we are"
    assert {"urlopen": CAPTION_URL} in FakeYDL.calls


async def test_subtitles_auto_track(client: AsyncClient) -> None:
    r = await client.post(
        "/api/youtube/subtitles", json={"url": URL, "lang": "en-orig", "auto": True}
    )
    assert r.status_code == 200
    assert len(r.json()["cues"]) == 3


@pytest.mark.parametrize("lang", ["en --exec id", "-o/tmp/x", "en;id", "../../etc"])
async def test_subtitles_rejects_injected_lang_before_ytdlp(client: AsyncClient, lang: str) -> None:
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": lang})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "INVALID_OPTIONS"
    assert FakeYDL.calls == []


@pytest.mark.parametrize(
    "url",
    [
        "https://evil.example.com/watch?v=jNQXAC9IVRw",
        "https://www.youtube.com/playlist?list=PL123",
        "https://www.youtube.com/watch?v=jNQXAC9IVRw;--exec",
        "--exec=id",
        "file:///etc/passwd",
    ],
)
async def test_subtitles_rejects_bad_urls_before_ytdlp(client: AsyncClient, url: str) -> None:
    for path, body in (
        ("/api/youtube/subtitles", {"url": url, "lang": "en"}),
        ("/api/youtube/captions", {"url": url}),
    ):
        r = await client.post(path, json=body)
        assert r.status_code == 400, (path, url, r.text)
        assert r.json()["error"]["code"] in {"INVALID_URL", "UNSUPPORTED_URL"}
    assert FakeYDL.calls == []


async def test_subtitles_missing_language(client: AsyncClient) -> None:
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "de"})
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NO_CAPTIONS"


async def test_subtitles_off_site_caption_url_is_not_fetched(client: AsyncClient) -> None:
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "fr", "auto": True})
    assert r.status_code == 404
    assert not any("urlopen" in c for c in FakeYDL.calls)


async def test_subtitles_size_cap(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(yc, "MAX_CAPTION_BYTES", 10)
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "en"})
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "FILE_TOO_LARGE"


async def test_subtitles_bad_payload_from_youtube(client: AsyncClient) -> None:
    FakeYDL.payload = b"<html>"
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "en"})
    assert r.status_code == 502
    assert r.json()["error"]["code"] == "CONVERSION_FAILED"


async def test_ytdlp_errors_are_mapped(client: AsyncClient) -> None:
    FakeYDL.error = Exception("ERROR: [youtube] jNQXAC9IVRw: Video unavailable")
    r = await client.post("/api/youtube/captions", json={"url": URL})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VIDEO_UNAVAILABLE"
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "en"})
    assert r.json()["error"]["code"] == "VIDEO_UNAVAILABLE"


async def test_youtube_disabled(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ENABLE_YOUTUBE", False)
    r = await client.post("/api/youtube/captions", json={"url": URL})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "TOOL_DISABLED"


async def test_access_code_required(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ACCESS_CODE", "secret")
    r = await client.post("/api/youtube/subtitles", json={"url": URL, "lang": "en"})
    assert r.status_code == 401
    assert FakeYDL.calls == []
    ok = await client.post(
        "/api/youtube/subtitles",
        json={"url": URL, "lang": "en"},
        headers={"x-access-code": "secret"},
    )
    assert ok.status_code == 200


async def test_request_validation(client: AsyncClient) -> None:
    r = await client.post("/api/youtube/subtitles", json={"url": URL})
    assert r.status_code == 422
    r = await client.post("/api/youtube/subtitles", json={"url": "x" * 3000, "lang": "en"})
    assert r.status_code == 422
