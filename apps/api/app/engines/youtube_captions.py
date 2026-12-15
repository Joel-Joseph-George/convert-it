"""YouTube subtitles, auto-captions and chapters, read with yt-dlp.

Nothing is written to disk and no job slot is used: one metadata request, then
(for /subtitles) one small caption download that is size-capped. The browser
turns the returned cues into SRT, VTT or TXT, with the same code it uses for
its own transcripts.

Untrusted input is limited to the video URL (validated and rebuilt as a
canonical watch URL) and a language code, which must match a strict pattern
and is only used to look up a key in yt-dlp's own result. Neither is ever
passed to yt-dlp as an option or on a command line. The caption URL we fetch
comes from yt-dlp and must be an https URL on youtube.com.
"""

import asyncio
import json
import re
from typing import Any
from urllib.parse import urlparse

import yt_dlp

from app.core.errors import AppError
from app.engines.youtube import base_ydl_options
from app.engines.youtube_errors import map_ytdlp_error
from app.engines.youtube_url import parse_canonical_youtube_url

# BCP-47-ish codes as yt-dlp reports them: "en", "pt-BR", "zh-Hans", "en-orig", "iw".
LANG_PATTERN = re.compile(r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$")
MAX_LANG_LENGTH = 35
MAX_CAPTION_BYTES = 5 * 1024 * 1024
MAX_CUES = 20_000
MAX_TRACKS = 300
CAPTION_HOSTS = frozenset({"www.youtube.com", "youtube.com", "m.youtube.com"})


def validate_lang(lang: str) -> str:
    """Accept only a plain language code (no spaces, slashes, quotes or options)."""
    if len(lang) > MAX_LANG_LENGTH or not LANG_PATTERN.match(lang):
        raise AppError(
            code="INVALID_OPTIONS",
            message="That is not a valid caption language.",
            status_code=422,
        )
    return lang


def _extract(canonical_url: str) -> dict[str, Any]:
    opts: dict[str, Any] = {**base_ydl_options(), "skip_download": True}
    with yt_dlp.YoutubeDL(opts) as ydl:
        res = ydl.extract_info(canonical_url, download=False)
    if not isinstance(res, dict):
        raise AppError(
            code="VIDEO_UNAVAILABLE",
            message="Could not retrieve video information.",
            status_code=422,
        )
    return res


async def _extract_info(raw_url: str) -> dict[str, Any]:
    canonical_url, _video_id = parse_canonical_youtube_url(raw_url)
    try:
        return await asyncio.to_thread(_extract, canonical_url)
    except AppError:
        raise
    except Exception as exc:
        raise map_ytdlp_error(exc, stage="captions") from exc


def _track_lists(info: dict[str, Any]) -> list[tuple[bool, dict[str, Any]]]:
    result: list[tuple[bool, dict[str, Any]]] = []
    for auto, key in ((False, "subtitles"), (True, "automatic_captions")):
        value = info.get(key)
        if isinstance(value, dict):
            result.append((auto, value))
    return result


def summarize_tracks(info: dict[str, Any]) -> list[dict[str, Any]]:
    """Caption tracks the video has, at most MAX_TRACKS.

    Order: the original-language auto-captions ("xx-orig"), then uploaded
    subtitles, then YouTube's machine translations, so the cap only ever drops
    translations (the browser sorts the list for display).
    """
    found: list[tuple[int, str, dict[str, Any]]] = []
    for auto, by_lang in _track_lists(info):
        for lang, formats in by_lang.items():
            if not isinstance(lang, str) or not LANG_PATTERN.match(lang):
                continue  # e.g. "live_chat", which is not a caption track
            if not isinstance(formats, list) or not formats:
                continue
            first = formats[0] if isinstance(formats[0], dict) else {}
            name = str(first.get("name") or lang)[:80]
            rank = (0 if lang.endswith("-orig") else 2) if auto else 1
            found.append((rank, lang, {"lang": lang, "name": name, "auto": auto}))
    found.sort(key=lambda item: (item[0], item[1]))
    return [track for _rank, _lang, track in found[:MAX_TRACKS]]


def summarize_chapters(info: dict[str, Any]) -> list[dict[str, Any]]:
    chapters: list[dict[str, Any]] = []
    raw = info.get("chapters")
    if not isinstance(raw, list):
        return chapters
    for item in raw[:1000]:
        if not isinstance(item, dict):
            continue
        start = item.get("start_time")
        end = item.get("end_time")
        if not isinstance(start, int | float) or not isinstance(end, int | float):
            continue
        title = str(item.get("title") or "").strip()[:200]
        chapters.append({"start": float(start), "end": float(end), "title": title})
    return chapters


async def list_captions(raw_url: str) -> dict[str, Any]:
    info = await _extract_info(raw_url)
    _canonical, video_id = parse_canonical_youtube_url(raw_url)
    return {
        "id": video_id,
        "title": str(info.get("title") or "YouTube video")[:300],
        "durationSec": int(info.get("duration") or 0),
        "tracks": summarize_tracks(info),
        "chapters": summarize_chapters(info),
    }


def _caption_url(info: dict[str, Any], lang: str, auto: bool) -> str:
    for is_auto, by_lang in _track_lists(info):
        if is_auto != auto:
            continue
        formats = by_lang.get(lang)
        if not isinstance(formats, list):
            break
        for fmt in formats:
            if isinstance(fmt, dict) and fmt.get("ext") == "json3" and fmt.get("url"):
                url = str(fmt["url"])
                parsed = urlparse(url)
                if parsed.scheme == "https" and (parsed.hostname or "") in CAPTION_HOSTS:
                    return url
        break
    raise AppError(
        code="NO_CAPTIONS",
        message="This video has no captions in that language.",
        status_code=404,
    )


def parse_json3(data: bytes) -> list[dict[str, Any]]:
    """Turn YouTube's json3 caption format into [{start, end, text}] in seconds.

    Auto-captions overlap (a line stays up while the next one types in), so each
    cue ends no later than the next one starts.
    """
    try:
        doc = json.loads(data)
    except (ValueError, UnicodeDecodeError) as exc:
        raise AppError(
            code="CONVERSION_FAILED",
            message="YouTube returned captions we could not read.",
            status_code=502,
        ) from exc
    events = doc.get("events") if isinstance(doc, dict) else None
    if not isinstance(events, list):
        return []
    cues: list[dict[str, Any]] = []
    for event in events:
        if not isinstance(event, dict):
            continue
        segs = event.get("segs")
        start_ms = event.get("tStartMs")
        if not isinstance(segs, list) or not isinstance(start_ms, int | float):
            continue
        text = "".join(str(s.get("utf8", "")) for s in segs if isinstance(s, dict))
        text = " ".join(text.replace("\n", " ").split())
        if not text:
            continue
        duration_ms = event.get("dDurationMs")
        duration = float(duration_ms) if isinstance(duration_ms, int | float) else 2000.0
        cues.append({"start": start_ms / 1000, "end": (start_ms + duration) / 1000, "text": text})
        if len(cues) >= MAX_CUES:
            break
    cues.sort(key=lambda c: c["start"])
    for current, following in zip(cues, cues[1:], strict=False):
        if following["start"] > current["start"]:
            current["end"] = min(current["end"], following["start"])
    return cues


def _download(canonical_url: str, lang: str, auto: bool) -> list[dict[str, Any]]:
    opts: dict[str, Any] = {**base_ydl_options(), "skip_download": True}
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(canonical_url, download=False)
        if not isinstance(info, dict):
            raise AppError(
                code="VIDEO_UNAVAILABLE",
                message="Could not retrieve video information.",
                status_code=422,
            )
        url = _caption_url(info, lang, auto)
        # urlopen goes through yt-dlp's own networking, so cookies and YT_PROXY apply.
        with ydl.urlopen(url) as response:
            data = response.read(MAX_CAPTION_BYTES + 1)
    if len(data) > MAX_CAPTION_BYTES:
        raise AppError(
            code="FILE_TOO_LARGE",
            message="These captions are too large to download.",
            status_code=413,
        )
    return parse_json3(data)


async def fetch_captions(raw_url: str, lang: str, auto: bool) -> dict[str, Any]:
    lang = validate_lang(lang)
    canonical_url, video_id = parse_canonical_youtube_url(raw_url)
    try:
        cues = await asyncio.to_thread(_download, canonical_url, lang, auto)
    except AppError:
        raise
    except Exception as exc:
        raise map_ytdlp_error(exc, stage="captions") from exc
    return {"id": video_id, "lang": lang, "auto": auto, "cues": cues}
