"""The embedded-player retry, direct links and size limits. Never touches the network."""

from pathlib import Path
from typing import Any

import pytest

from app.core.config import settings
from app.core.errors import AppError
from app.engines.youtube import (
    FALLBACK_CLIENT,
    download_youtube,
    extract_video_info,
    pick_direct_download,
    with_client_fallback,
)
from app.jobs.models import JobRecord

URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw"
BOT_CHECK = "ERROR: [youtube] jNQXAC9IVRw: Sign in to confirm you’re not a bot."
DIRECT = {
    "url": "https://rr1---sn-abc.googlevideo.com/videoplayback?itag=18",
    "protocol": "https",
    "vcodec": "avc1",
    "acodec": "mp4a",
    "height": 360,
    "ext": "mp4",
}


def _client(opts: dict[str, Any]) -> str:
    args = opts.get("extractor_args", {})
    return str(args.get("youtube", {}).get("player_client", ["default"])[0])


def test_no_retry_when_the_first_lookup_works() -> None:
    seen: list[str] = []
    with_client_fallback(lambda opts: seen.append(_client(opts)), stage="info")
    assert seen == ["default"]


def test_retries_as_embedded_player_when_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "YT_PROXY", "http://proxy.test:8080")
    seen: list[str] = []

    def operate(opts: dict[str, Any]) -> str:
        assert opts["proxy"] == "http://proxy.test:8080"
        seen.append(_client(opts))
        if len(seen) == 1:
            raise RuntimeError(BOT_CHECK)
        return "ok"

    assert with_client_fallback(operate, stage="info") == "ok"
    assert seen == ["default", FALLBACK_CLIENT]


def test_other_errors_are_not_retried() -> None:
    seen: list[str] = []

    def operate(opts: dict[str, Any]) -> None:
        seen.append(_client(opts))
        raise RuntimeError("ERROR: Private video")

    with pytest.raises(AppError) as exc:
        with_client_fallback(operate, stage="info")
    assert exc.value.code == "VIDEO_UNAVAILABLE"
    assert seen == ["default"]


def test_reports_the_block_when_the_retry_fails_too() -> None:
    def operate(opts: dict[str, Any]) -> None:
        if _client(opts) == "default":
            raise RuntimeError(BOT_CHECK)
        raise RuntimeError("Video unavailable. Playback on other websites has been disabled")

    with pytest.raises(AppError) as exc:
        with_client_fallback(operate, stage="info")
    assert exc.value.code == "UPSTREAM_BLOCKED"


def test_direct_download_link() -> None:
    small = {**DIRECT, "height": 144, "url": "https://rr1.googlevideo.com/videoplayback?itag=17"}
    direct = pick_direct_download({"title": "A & B/ü?", "formats": [small, DIRECT]})
    assert direct == {
        "url": f"{DIRECT['url']}&title=A%20%26%20B%2F%C3%BC%3F",
        "height": 360,
        "ext": "mp4",
    }


@pytest.mark.parametrize(
    "override",
    [
        {"acodec": "none"},
        {"vcodec": "none"},
        {"protocol": "m3u8_native"},
        {"height": None},
        {"url": None},
        {"url": "http://rr1.googlevideo.com/videoplayback"},
        {"url": "https://googlevideo.com.evil.test/videoplayback"},
    ],
)
def test_no_direct_link_for_unsuitable_streams(override: dict[str, Any]) -> None:
    assert pick_direct_download({"formats": [{**DIRECT, **override}]}) is None


class FakeYDL:
    """Blocks the default client; the embedded one offers a single stream."""

    clients: list[str] = []
    downloaded_bytes = 0

    def __init__(self, opts: dict[str, Any]) -> None:
        self.opts = opts
        FakeYDL.clients.append(_client(opts))

    def __enter__(self) -> "FakeYDL":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def extract_info(self, _url: str, download: bool = True) -> dict[str, Any]:
        assert download is False
        if _client(self.opts) == "default":
            raise RuntimeError(BOT_CHECK)
        return {"title": "Zoo", "duration": 19, "formats": [DIRECT]}

    def process_ie_result(self, _info: dict[str, Any], download: bool) -> None:
        assert download is True
        for hook in self.opts["progress_hooks"]:
            hook({"status": "downloading", "downloaded_bytes": FakeYDL.downloaded_bytes})
        Path(self.opts["outtmpl"]).parent.joinpath("Zoo.mp4").write_bytes(b"video")


@pytest.fixture
def fake_ytdlp(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    FakeYDL.clients = []
    FakeYDL.downloaded_bytes = 0
    monkeypatch.setattr(settings, "TMP_DIR", str(tmp_path))
    monkeypatch.setattr("app.engines.youtube.yt_dlp.YoutubeDL", FakeYDL)


def _job() -> JobRecord:
    return JobRecord(
        id="job1",
        type="youtube",
        toolId="youtube-download",
        jobClass="youtube",
        clientIp="127.0.0.1",
        originalFilename="youtube_jNQXAC9IVRw",
        options={"url": URL, "mode": "video", "format": "mp4"},
    )


async def _ignore_progress(_pct: int, _stage: str | None) -> None:
    return None


@pytest.mark.usefixtures("fake_ytdlp")
async def test_info_and_download_use_the_fallback() -> None:
    info = await extract_video_info(URL)
    assert info["directDownload"]["height"] == 360
    result = await download_youtube(_job(), _ignore_progress)
    assert result.filename == "Zoo.mp4"
    assert FakeYDL.clients == ["default", FALLBACK_CLIENT] * 2


@pytest.mark.usefixtures("fake_ytdlp")
async def test_download_stops_at_the_size_limit() -> None:
    FakeYDL.downloaded_bytes = settings.YT_MAX_FILESIZE_MB * 1024 * 1024 + 1
    with pytest.raises(AppError) as exc:
        await download_youtube(_job(), _ignore_progress)
    assert exc.value.code == "FILE_TOO_LARGE"
