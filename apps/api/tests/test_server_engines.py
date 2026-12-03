"""Tests for the LibreOffice server engine (Office to PDF, incl. legacy .doc/.ppt)."""

import asyncio
import os
import shutil
from collections.abc import AsyncGenerator
from typing import Any
from unittest.mock import AsyncMock, Mock, patch

import httpx
import pytest

from app.core.config import settings
from app.core.errors import AppError
from app.engines.libreoffice import convert_with_libreoffice
from app.jobs.models import JobRecord
from app.jobs.queue import MemoryJobQueue
from app.jobs.runner import JobRunner
from app.jobs.store import MemoryJobStore
from app.main import app

FIXTURES_DIR = os.path.join(os.path.dirname(__file__), "fixtures")
SAMPLE_DOC = os.path.join(FIXTURES_DIR, "sample_doc.docx")


@pytest.fixture
async def test_app(tmp_path: Any) -> AsyncGenerator[httpx.AsyncClient, None]:
    """Test client with memory store, queue, and runner initialized."""
    old_tmp = settings.TMP_DIR
    settings.TMP_DIR = str(tmp_path)
    try:
        store = MemoryJobStore()
        queue = MemoryJobQueue()
        runner = JobRunner(store, queue)

        runner.register_engine("word-to-pdf", convert_with_libreoffice)
        runner.register_engine("powerpoint-to-pdf", convert_with_libreoffice)
        await runner.start()

        app.state.store = store
        app.state.queue = queue
        app.state.runner = runner
        app.state.is_draining = False
        app.state.startup_time = 0.0

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            yield client

        await runner.stop()
    finally:
        settings.TMP_DIR = old_tmp


# --- libreoffice tests ---


@pytest.mark.asyncio
async def test_libreoffice_disabled_when_binary_missing() -> None:
    """When soffice/libreoffice binary is absent, TOOL_DISABLED 503 is returned."""
    with patch("app.engines.libreoffice.find_libreoffice_binary", return_value=None):
        job = JobRecord(
            id="job-lo-test",
            type="convert",
            toolId="word-to-pdf",
            inputPath=SAMPLE_DOC,
            originalFilename="notes.docx",
        )
        with pytest.raises(AppError) as exc_info:
            await convert_with_libreoffice(job, AsyncMock())
        assert exc_info.value.code == "TOOL_DISABLED"
        assert exc_info.value.status_code == 503


@pytest.mark.asyncio
async def test_libreoffice_mocked_execution(tmp_path: Any) -> None:
    """LibreOffice engine executes with unique profile directory and produces output PDF."""
    job_dir = str(tmp_path / "job-lo-mock")
    os.makedirs(job_dir, exist_ok=True)
    input_file = os.path.join(job_dir, "input.docx")
    shutil.copy2(SAMPLE_DOC, input_file)

    job = JobRecord(
        id="job-lo-mock",
        type="convert",
        toolId="word-to-pdf",
        inputPath=input_file,
        originalFilename="document.docx",
    )

    expected_pdf = os.path.join(job_dir, "document.pdf")

    # Mock subprocess to write an empty or small valid PDF on execution
    async def fake_create_subprocess_exec(*cmd: Any, **_kwargs: Any) -> Any:
        # Check command structure
        assert "-env:UserInstallation=" in cmd[2]
        assert "--convert-to" in cmd
        assert "pdf" in cmd

        # Real LibreOffice names the output after the input file ("input.pdf")
        with open(os.path.join(job_dir, "input.pdf"), "wb") as f:
            f.write(b"%PDF-1.4\n%Fake PDF\n%%EOF")

        mock_proc = AsyncMock()
        mock_proc.returncode = 0
        mock_proc.communicate.return_value = (b"", b"")
        return mock_proc

    with (
        patch("app.engines.libreoffice.find_libreoffice_binary", return_value="/usr/bin/soffice"),
        patch("asyncio.create_subprocess_exec", side_effect=fake_create_subprocess_exec),
    ):
        result = await convert_with_libreoffice(job, AsyncMock())

    assert result.filename == "document.pdf"
    assert result.mime == "application/pdf"
    assert result.sizeBytes > 0
    assert os.path.exists(expected_pdf)


@pytest.mark.asyncio
async def test_libreoffice_timeout_handling(tmp_path: Any) -> None:
    """LibreOffice engine raises CONVERSION_TIMEOUT when execution exceeds threshold."""
    job_dir = str(tmp_path / "job-lo-timeout")
    os.makedirs(job_dir, exist_ok=True)
    input_file = os.path.join(job_dir, "input.docx")
    shutil.copy2(SAMPLE_DOC, input_file)

    job = JobRecord(
        id="job-lo-timeout",
        type="convert",
        toolId="word-to-pdf",
        inputPath=input_file,
    )

    mock_proc = AsyncMock()
    mock_proc.returncode = None
    mock_proc.communicate.side_effect = TimeoutError()
    mock_proc.terminate = Mock()

    with (
        patch("app.engines.libreoffice.find_libreoffice_binary", return_value="/usr/bin/soffice"),
        patch("asyncio.create_subprocess_exec", return_value=mock_proc),
        patch("os.killpg", return_value=None, create=True),
        patch("os.getpgid", return_value=12345, create=True),
    ):
        with pytest.raises(AppError) as exc_info:
            await convert_with_libreoffice(job, AsyncMock())

        assert exc_info.value.code == "CONVERSION_TIMEOUT"
        assert exc_info.value.status_code == 504


# --- API Integration Tests ---


def _fake_soffice(*cmd: Any, **_kwargs: Any) -> Any:
    """Stand-in for soffice: writes <input>.pdf next to the input, as LibreOffice does."""
    input_path = cmd[-1]
    out_dir = cmd[cmd.index("--outdir") + 1]
    base, _ = os.path.splitext(os.path.basename(input_path))
    with open(os.path.join(out_dir, f"{base}.pdf"), "wb") as f:
        f.write(b"%PDF-1.4\n%Fake PDF\n%%EOF")
    proc = AsyncMock()
    proc.returncode = 0
    proc.communicate.return_value = (b"", b"")
    return proc


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("tool_id", "filename", "mime"),
    [
        ("word-to-pdf", "legacy.doc", "application/msword"),
        ("powerpoint-to-pdf", "slides.ppt", "application/vnd.ms-powerpoint"),
    ],
)
async def test_api_converts_legacy_office_files(
    test_app: httpx.AsyncClient, tool_id: str, filename: str, mime: str
) -> None:
    """The web app sends old binary .doc/.ppt files here; they go through LibreOffice."""
    with (
        patch("app.engines.libreoffice.find_libreoffice_binary", return_value="/usr/bin/soffice"),
        patch("asyncio.create_subprocess_exec", side_effect=_fake_soffice),
    ):
        response = await test_app.post(
            "/api/jobs/convert",
            data={"toolId": tool_id},
            # OLE2 compound-file header, as in real .doc/.ppt files
            files={"file": (filename, b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 504, mime)},
        )
        assert response.status_code == 202
        job_id = response.json()["jobId"]

        for _ in range(40):
            await asyncio.sleep(0.1)
            res = await test_app.get(f"/api/jobs/{job_id}")
            assert res.status_code == 200
            snap = res.json()
            if snap["status"] == "succeeded":
                break
            if snap["status"] == "failed":
                pytest.fail(f"Job failed unexpectedly: {snap.get('error')}")
        else:
            pytest.fail("Job did not finish in time")

    expected = os.path.splitext(filename)[0] + ".pdf"
    assert snap["result"]["filename"] == expected
    download_res = await test_app.get(f"/api/jobs/{job_id}/download")
    assert download_res.status_code == 200
    assert download_res.content.startswith(b"%PDF")


@pytest.mark.asyncio
async def test_api_rejects_removed_pdf_converters(test_app: httpx.AsyncClient) -> None:
    """PDF to Word/Excel now run in the browser; the API no longer has engines for them."""
    for tool_id in ("pdf-to-word", "pdf-to-excel"):
        response = await test_app.post(
            "/api/jobs/convert",
            data={"toolId": tool_id},
            files={"file": ("a.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
        )
        if response.status_code == 202:
            job_id = response.json()["jobId"]
            for _ in range(40):
                await asyncio.sleep(0.05)
                snap = (await test_app.get(f"/api/jobs/{job_id}")).json()
                if snap["status"] in ("succeeded", "failed"):
                    break
            assert snap["status"] == "failed"
        else:
            assert response.status_code >= 400


@pytest.mark.asyncio
async def test_api_limits_exposes_server_tools(test_app: httpx.AsyncClient) -> None:
    """GET /api/limits returns serverTools map with boolean flags."""
    res = await test_app.get("/api/limits")
    assert res.status_code == 200
    data = res.json()
    assert "serverTools" in data
    server_tools = data["serverTools"]
    assert "pdf-to-word" not in server_tools
    assert "pdf-to-excel" not in server_tools
    assert "word-to-pdf" in server_tools
