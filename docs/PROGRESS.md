# ConvertIt: Project Progress & Phase Log

---

## Phase 0: Foundations

### 1. What was built
- **Repository & Monorepo Structure:**
  - Initialized Git repository and monorepo structure with npm workspaces (`apps/web`, `apps/api`).
  - Added `.gitignore`, `.env.example` documenting all server, security, and client environment variables.
  - Setup CI skeleton in `.github/workflows/ci.yml` with path-filtered jobs for frontend (lint, type-check, vitest, build, npm audit) and backend (ruff check/format, mypy, pytest, pip-audit).
- **Design Analysis & Token Specifications:**
  - Completely read `docs/ANTIGRAVITY_PROMPT.md`, `design/README.md`, both `DESIGN.md` files (`design/utilitarian_precision/DESIGN.md` for light theme, `design/obsidian_utility/DESIGN.md` for dark theme), and all 21 `screen.png` files.
  - Authored `docs/DESIGN_NOTES.md` documenting the design tokens, font hierarchy, screen-to-component mapping, and documented/resolved all discrepancies between the designs and the master specification.
  - Authored `docs/THIRD_PARTY.md` documenting all dependencies and their licenses.
- **Frontend Architecture (`apps/web`):**
  - Scaffolded React 19 + TypeScript (strict mode) + Vite setup.
  - Integrated `@fontsource/inter` (weights 400, 500, 600) and `@fontsource/jetbrains-mono` for 100% self-hosted typography with zero external runtime network requests.
  - Configured Tailwind CSS with custom colors mapped to `:root` and `.dark` CSS variables in `tokens.css`.
  - Built core UI primitives and shell layout components:
    - `tokens.css` with exact prose theme values from both design specifications.
    - `globals.css` with strict 2px accent focus-visible rings and negative letter-spacing for large text.
    - `button.tsx` (Radix Slot primitive, 40px regular height, 32px small, rounded 10px).
    - `settingsStore.ts` (Zustand store managing theme and optional access code, persisting to `localStorage`).
    - `ThemeToggle.tsx` (toggles light/dark modes with instant document class update and system preference detection).
    - `TopBar.tsx` (brand wordmark with "Convert" in text color and "It" in accent, "All tools" navigation link, search trigger, theme toggle).
    - `Footer.tsx` (minimal footer with "Made for personal use", "Files processed in your browser", and GitHub repository link).
  - Setup TanStack Router with file-based routing:
    - `__root.tsx`: TopBar, content shell (`max-w-content` 720px / `max-w-grid` 960px), 404 NotFound component, Footer.
    - `index.tsx`: Home screen foundation matching `convertit_home_updated_popular_tools`.
    - `tools.index.tsx`: All Tools directory foundation matching `convertit_all_tools_desktop`.
- **Backend Architecture (`apps/api`):**
  - Python 3.12 virtual environment with `pyproject.toml`.
  - FastAPI application with strict typing, CORS middleware, and `/api/health` endpoint.
  - Tooling configured: `ruff` (linter and formatter), `mypy` (strict mode on `app/` and `tests/`), and `pytest` + `pytest-asyncio` with httpx client test.

### 2. What was verified
- **Frontend Quality Gates:**
  - `npm run lint` (ESLint 9 flat config): 0 errors, 0 warnings.
  - `npm run type-check` (`tsc --noEmit`): 0 errors.
  - `npm run test` (Vitest): 3 test suites, 9 tests passing (`theme.test.tsx`, `button.test.tsx`, `footer.test.tsx`).
  - `npm run build` (Vite production build): Successfully generated production bundles, self-hosting fonts with zero external CDN dependencies.
- **Backend Quality Gates:**
  - `ruff check app tests`: All checks passed.
  - `ruff format --check app tests`: All files properly formatted.
  - `mypy app tests`: Strict typing passed with no issues found.
  - `pytest`: Async test suite passed (`test_health_check` returning 200 and `{status: 'ok', version: '0.1.0'}`).

### 3. What could not be verified
- Live GitHub Actions run in GitHub cloud (repository is currently local; CI workflow file `.github/workflows/ci.yml` is prepared and verified against local tool runs).

---

## Phase 1: Registry and UI (no real conversion yet)

### 1. What was built
- **Tool Registry Architecture (`features/registry`):**
  - `types.ts`: Core type abstractions (`Category`, `EngineKind`, `ToolOption`, `ToolDefinition`) strictly conforming to Section 5.
  - `tools.ts`: Full initial catalogue containing all 27 tools across Image, Audio, Video, Data, PDF, Text, and Server Documents. Enforced `popular: true` on the designated 8 tools.
  - `validate.ts`: Registry validation engine checking ID uniqueness, category membership, engine ID registration in `KNOWN_ENGINE_IDS`, input/output formats, and limits. Validates at startup and in tests.
  - `search.ts`: Deterministic client fuzzy/relevance scoring function supporting multi-term queries, exact/prefix name matches, and keyword lookups (e.g., "spreadsheet", "transcode", "png").
- **Client Queue Store (`features/queue`):**
  - `queueStore.ts`: Zustand store managing tool-specific file queues with status machine (`ready → converting → done | failed | cancelled`), 20-file batch limit, object URL cleanup, target format selection, tool option state, and fake conversion progress simulation for Phase 1 verification.
- **Shared UI Component Inventory:**
  - `EngineBadge.tsx`: Badges tools as "In your browser" (green dot) or "Server" (neutral dot), with optional "Best effort" tag.
  - `PrivacyLine.tsx`: Renders local browser privacy guarantee (Lock icon) or ephemeral server note (Cloud icon).
  - `StatusPill.tsx`: 20px status pill with dot indicator (green for complete, amber pulse for converting, red for error, neutral for ready).
  - `ProgressBar.tsx`: 4px track, linear width transition, solid accent fill turning green upon completion.
  - `ErrorAlert.tsx` & `errorToView.ts`: Maps all 12+ error codes from Section 10 to calm, actionable inline alert cards (soft red for hard errors, warm amber for limits).
  - `EmptyState.tsx`: Reusable empty state card with icon, message, and action trigger.
- **Tool Template & Interaction Components (`components/tool`):**
  - `FormatPills.tsx`: 32px height format chips (`rounded-chip`), uppercase typography, solid accent selection state.
  - `OptionsPanel.tsx`: Dynamic form generator rendering selects, sliders, toggles, numbers, and text inputs based on `tool.options`, with collapsible advanced parameters accordion.
  - `DropZone.tsx`: 1px dashed dropzone target with neutral surface fill, active dragover tint, and "Choose files" button alternative. Supports full-size and compact modes.
  - `FileRow.tsx`: File queue row showing file type icon, name, formatted file size, target format, progress bar with percentage, download trigger upon completion, and remove/clear action.
  - `FileQueue.tsx`: Batch queue container with item counter, "Download all (ZIP)", and "Clear all" actions.
- **Home & Tools Directory Views:**
  - `UrlInput.tsx`: Link ingestion bar with clipboard paste handling, client URL validation, and inline `ErrorAlert` integration.
  - `PopularToolsStrip.tsx`: Strip dynamically querying `getPopularTools()` from the registry, linking to `/tools/$toolId`.
  - `ToolSearch.tsx`: Search input with ⌘K / Ctrl+K keyboard shortcut focus and quick clear.
  - `CategoryChips.tsx`: Horizontal category selector for instant tool filtering.
  - `ToolCard.tsx`: Tool grid card with engine badge, format chips, and direct link to tool converter page.
  - `ToolGrid.tsx`: Responsive 1-col (mobile) to 3-col (desktop) grid with empty state fallback.
  - `apps/web/src/routes/tools.index.tsx`: `/tools` route with URL query param sync (`?q=&category=`).
  - `apps/web/src/routes/tools.$toolId.tsx`: Single shared tool page template at `/tools/$toolId` wired to registry, queue store, options panel, format pills, dropzone, and fake progress runner.
  - 404 handler for unknown tool IDs with "Browse all tools" recovery link.

### 2. What was verified
- **Visual & Layout Conformance:**
  - Verified against design screens in `design/` across desktop and 390px mobile viewports in both Light and Dark themes.
  - Focus rings adhere to 2px accent with 2px offset.
  - Inter (weights 400, 500, 600 only) and JetBrains Mono rendering locally.
- **Testing & Quality Gates:**
  - `npm run lint`: **0 errors, 0 warnings** across all files.
  - `npm run type-check`: **0 errors** (`tsc --noEmit`).
  - `npm run test`: **11 test suites, 40 tests passing** in Vitest:
    - Registry validation (`registry.test.ts`)
    - Search scoring & filtering (`search.test.ts`)
    - Queue store state machine (`queue.test.ts`)
    - Format pills (`formatPills.test.tsx`)
    - Options panel (`optionsPanel.test.tsx`)
    - Dropzone (`dropZone.test.tsx`)
    - Engine badge (`engineBadge.test.tsx`)
    - Error alert & error mapping (`errorAlert.test.tsx`)
    - Button variants (`button.test.tsx`)
    - Theme toggle (`theme.test.tsx`)
    - Footer (`footer.test.tsx`)
  - `npm run build`: Production bundle built successfully (1.07s).
  - Backend: `ruff check`, `ruff format --check`, `mypy app tests`, and `pytest` **all green with zero errors**.

### 3. What could not be verified
- Real media transcoding / browser WASM conversions (mock/fake progress used in Phase 1; real WebAssembly engines implemented in Phase 2).

---

## Phase 2: Browser Engines

### 1. What was built
- **Core Conversion Engine Layer (`features/engines`):**
  - `types.ts`: Defined `ConvertContext`, `ConvertResult`, `BrowserEngine` interface, and `EngineError` matching Section 6.3 error specifications.
  - `zipUtil.ts`: Pure in-memory ZIP archiver built on `fflate` for "Download all (ZIP)" multi-file exports with auto-naming.
  - `textEngine.ts`:
    - `markdown-to-html`: Converts Markdown to sanitized HTML via `marked`.
    - `html-to-markdown`: Converts HTML to Markdown via `turndown`.
  - `dataEngine.ts`:
    - `sheetjs-data`: Multi-directional conversion between CSV, XLSX, and JSON using `xlsx` (SheetJS).
    - Supports custom CSV delimiters (comma, semicolon, tab, pipe) and first-5-rows data preview extraction via `getPreviewRows()`.
  - `imageEngine.ts`:
    - Canvas / OffscreenCanvas client-side conversion for `image-convert`, `image-compress`, `image-resize`, and `svg-to-png`.
    - EXIF metadata stripping by canvas redrawing; quality control and dimension scaling.
  - `heicEngine.ts`:
    - `heic-to-jpg`: Apple HEIC/HEIF photo conversion via dynamic import of `heic2any` to keep initial bundle size light.
  - `pdfEngine.ts`:
    - `pdf-lib` implementations: `merge-pdf` (multi-file sequence merging), `split-pdf` (page extraction), `rotate-pdf` (90/180/270 degree rotation), `remove-pdf-pages` (1-indexed page deletion), `images-to-pdf` (JPG/PNG embedding).
    - `pdfjs-dist` implementation: `pdf-to-text` text extraction via self-hosted worker.
  - `ffmpegEngine.ts`:
    - WebAssembly single-threaded FFmpeg runner (`@ffmpeg/ffmpeg`) for `audio-convert`, `video-convert`, `video-to-gif`, and `video-to-audio`.
    - Dynamic load of local self-hosted WASM binaries (`/vendor/ffmpeg/ffmpeg-core.js`), abort controller cancellation support, and virtual filesystem cleanup.
  - `registry.ts`:
    - Central dispatcher mapping tool definitions to their corresponding engine implementations.
    - Pre-flight checks: file size limit verification, input format validation, and safe filename collision deduplication (`filename (1).ext`).
- **Zero Third-Party Runtime Asset Setup:**
  - Placed `@ffmpeg/core` (`ffmpeg-core.js`, `ffmpeg-core.wasm`) and `pdfjs-dist` worker (`pdf.worker.min.mjs`) in `apps/web/public/vendor/`.
  - Added npm build lifecycle script `"copy-vendor"` to copy vendor assets during setup and build.
- **Queue Store & UI Integration:**
  - Refactored `queueStore.ts` from fake simulation to real async engine execution with per-file `AbortController`, real progress, output Blob generation, and direct single or batch ZIP download.
  - Added `DataPreviewTable.tsx` for real-time 5-row preview of spreadsheets/CSV files.
  - Updated tool page (`tools.$toolId.tsx`) to render preview tables and handle real conversions.

### 2. What was verified
- **Unit & Engine Test Suites:**
  - `textEngine.test.ts`: Markdown to HTML and HTML to Markdown transformations.
  - `dataEngine.test.ts`: CSV to JSON, JSON to CSV, XLSX to CSV, custom delimiter handling, and preview table parsing.
  - `pdfEngine.test.ts`: PDF merging, page rotation, page removal, and text extraction.
  - `zipUtil.test.ts`: Multi-file ZIP archive generation via `fflate`.
  - `limitsAndErrors.test.ts`: File size cap enforcement (e.g., rejecting files over maxBytes), invalid format rejection, and filename collision deduplication logic.
- **Quality Gates:**
  - `npm run lint`: **0 errors, 0 warnings** across all files.
  - `npm run type-check`: **0 errors** (`tsc --noEmit`).
  - `npm run test`: **16 test suites, 54 tests passing** in Vitest.
  - `npm run build`: Production Vite build successful with self-hosted assets and code-splitting.
  - Backend: `ruff`, `mypy`, `pytest` all green.

### 3. What could not be verified
- Full WebAssembly execution of FFmpeg inside headless JSDOM test runner (FFmpeg WASM requires browser WebAssembly and SharedArrayBuffer/Blob URLs, verified via mock wrappers in Node and build asset bundling).

---

## Phase 3: Backend Core

### 1. What was built
- **Configuration & Environment (`app/core/config.py`):**
  - Strongly typed Pydantic Settings reading environment variables and `.env`.
  - Configurable defaults conforming to Section 8.6 table (`MAX_UPLOAD_MB=25`, `CONCURRENCY_HEAVY=1`, `CONCURRENCY_YOUTUBE=2`, `CONCURRENCY_LIGHT=2`, `MAX_QUEUE_LENGTH=20`, `RATE_LIMIT_PER_MIN=60`, etc.).
  - Production guard: refuses to start if `ALLOWED_ORIGINS` is empty or contains `*`.
- **Structured JSON Logging (`app/core/logging.py`):**
  - Configured `structlog` with JSON renderer in production and development console formatter.
  - Sanitization processor redacting sensitive keys (`access_code`, `cookie`, `token`, `filename`).
- **Error Model (`app/core/errors.py`):**
  - Unified error schema: `{ "error": { "code", "message", "retryable", "retryAfterSec", "details" } }`.
  - Central error catalogue mapping all 24 standard error codes to HTTP status and retryability.
  - Custom `AppError` and unhandled exception handler logging server-side and returning `INTERNAL` with a request ID.
- **Security & Admission Control (`app/core/security.py`, `app/core/admission.py`, `app/core/rate_limit.py`):**
  - Reverse proxy IP resolution honoring `TRUSTED_PROXY_HOPS`.
  - Constant-time `X-Access-Code` verification via `secrets.compare_digest`.
  - Filename sanitization stripping cross-platform path traversal (`/` and `\`), control characters, null bytes, and length bounding.
  - Magic-byte sniffing via `filetype` library.
  - Request ID tracking via `RequestContextMiddleware` generating UUID4 `X-Request-Id`.
  - Rate limiting: sliding window per-IP counter for API requests (default 60/min) and job creations (default 20 / 10 min).
  - Strict admission control pipeline executing Section 8.3 checks in order:
    1. Access code (`AUTH_REQUIRED`)
    2. Per-IP rate limits (`RATE_LIMITED` + `Retry-After`)
    3. Active jobs per IP cap (`RATE_LIMITED`)
    4. Global queue capacity (`QUEUE_FULL` + `Retry-After`)
    5. Temp disk usage check (`SERVER_BUSY`)
- **Job System & State Management (`app/jobs/`):**
  - `JobRecord` internal model and `JobSnapshot` public API model with 128-bit unguessable tokens (`secrets.token_urlsafe(16)`).
  - Storage backends (`store.py`): `MemoryJobStore` (dict + asyncio safety) and `RedisJobStore` (Redis hashes + sliding rate limits, compatible with `fakeredis`).
  - Queue backends (`queue.py`): `MemoryJobQueue` (asyncio queues) and `RedisJobQueue` (Redis lists) supporting 1-indexed position lookups and pre-execution cancellation.
  - `JobRunner` (`runner.py`): worker pool managing concurrency per class (`heavy`, `youtube`, `light`), `psutil` memory guard preventing heavy job admission when free RAM < `MIN_FREE_MEM_MB`, external process tree termination (`os.killpg`), monotonic progress throttling (~4 updates/sec), and SSE subscriber event dispatch.
  - `echo_engine` (`app/engines/echo.py`): fake echo conversion engine exercising the entire upload-to-download lifecycle with staged progress.
- **Disk & Record Lifecycle (`app/jobs/cleanup.py`):**
  - Startup temp directory wiper (`wipe_temp_directory`) removing orphan files.
  - Background periodic task running every 60s to expire result files (15m TTL), age job records (60m TTL), and clean directories 60s after first download.
  - Graceful shutdown lifespan: reports `draining` status on `/api/health`, drains running jobs up to `SHUTDOWN_GRACE_SEC`, and cleans up resources.
- **API Endpoints (`app/api/`):**
  - `GET /api/health`: reports operational state, version, uptime, yt-dlp version, and queue status (`{running, queued}`).
  - `GET /api/limits`: exposes server quotas, concurrency, and feature flags.
  - `POST /api/jobs/convert`: streaming multipart upload direct to disk without RAM buffering, validating size limits during stream. Returns `202 {jobId}`.
  - `GET /api/jobs/{id}`: returns job snapshot.
  - `GET /api/jobs/{id}/events`: SSE stream with 15s heartbeat comments (`: ping\n\n`) and live status/progress/done/error events.
  - `DELETE /api/jobs/{id}`: cancels queued or running job, terminates subprocesses, and cleans directory.
  - `GET /api/jobs/{id}/download`: streams converted file with safe `Content-Disposition`, security headers, and 60s cleanup timer.
- **Infrastructure & Documentation:**
  - `apps/api/Dockerfile`: multi-stage Python 3.12-slim build, non-root user (`appuser:10001`), ffmpeg, `/tmp/convertit` tmpfs support, and `/api/health` Docker healthcheck.
  - `docker-compose.yml`: services for `api` and optional `redis` (under profile `redis`).
  - `scripts/youtube_smoke_test.py`: standalone diagnostic script extracting live YouTube metadata.
  - `scripts/bump_ytdlp.sh`: helper script to update yt-dlp.
  - `docs/API.md`: complete HTTP API documentation conforming to the OpenAPI specification.
  - `.github/workflows/ci.yml`: added Docker build verification step to backend CI pipeline.

### 2. What was verified
- **Backend Quality Gates:**
  - `ruff check app tests`: **0 errors, 0 warnings**.
  - `ruff format --check app tests`: **All 23 source files formatted**.
  - `mypy app tests`: **Strict typing passed with 0 errors across 23 source files**.
  - `pytest`: **23 tests passing in 0.65s**:
    - `test_health.py`: health status, version, uptime, and queue counts.
    - `test_security.py`: filename traversal, null bytes, control chars, length caps, magic-byte sniffing, proxy hops, and access code enforcement.
    - `test_store_and_queue.py`: CRUD, active IP counters, rate limits, and queue position lookups on **both Memory and FakeRedis**.
    - `test_limits_and_admission.py`: limits schema, active job caps, global queue backpressure, and server draining.
    - `test_job_lifecycle.py`: full upload-to-download lifecycle with echo engine on **both Memory and FakeRedis**, file size limit enforcement (413), corrupt payload rejection (422), cancellation, and server draining rejection (503).
- **Docker Verification:**
  - Built `convertit-api:test` image cleanly from `apps/api/Dockerfile`.
  - Started container and verified Docker container healthcheck: reports `"Status": "healthy"`, exit code 0, and `/api/health` returning 200 with active yt-dlp version.
- **YouTube Live Smoke Test:**
  - Executed `scripts/youtube_smoke_test.py` against live YouTube video ("Me at the zoo"). Successfully extracted metadata, duration (19s), and 24 stream formats using yt-dlp 2026.10.26.
- **Frontend Quality Gates:**
  - `npm run lint`: **0 errors, 0 warnings**.
  - `npm run type-check`: **0 errors**.
  - `npm run test`: **16 test suites, 54 tests passing**.
  - `npm run build`: Production bundle builds cleanly in 2.34s.

### 3. What could not be verified
- Production cloud deployment (target host and domain are not yet decided per Section 16; backend is host-agnostic, single-instance, and fully containerized).

---

## Phase 4: YouTube Module

### 1. What was built
- **Backend URL Canonicalization & Security (`app/engines/youtube_url.py`):**
  - Strict host allowlist (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`).
  - Automatic `http` to `https` protocol upgrade.
  - Rejection of URLs with userinfo credentials (`admin:pass@youtube.com`).
  - Rejection of unsupported endpoints: playlists, channels, user profiles, feeds (`UNSUPPORTED_URL`).
  - Strict 11-character regex verification (`^[a-zA-Z0-9_-]{11}$`) extracting video IDs from `/watch?v=`, `/shorts/`, `/live/`, and `youtu.be/`.
  - Rebuilding clean canonical target URL (`https://www.youtube.com/watch?v=<id>`) before dispatching to yt-dlp.
- **Backend Error Mapping (`app/engines/youtube_errors.py`):**
  - Pure mapping function converting yt-dlp exceptions into sanitized, user-friendly `AppError` payloads:
    - Bot verification / Captcha $\rightarrow$ `UPSTREAM_BLOCKED` (502, retryable)
    - Age-restricted $\rightarrow$ `AGE_RESTRICTED` (422)
    - Live stream / Premiere $\rightarrow$ `LIVE_NOT_SUPPORTED` (422)
    - Private / Removed / Copyright / Geo-blocked $\rightarrow$ `VIDEO_UNAVAILABLE` (422)
    - Duration limit exceeded $\rightarrow$ `VIDEO_TOO_LONG` (422)
    - File size cap exceeded $\rightarrow$ `FILE_TOO_LARGE` (413)
    - Network timeout / unreachable $\rightarrow$ `UPSTREAM_ERROR` (502, retryable)
    - General failures $\rightarrow$ `CONVERSION_FAILED` (500)
- **Backend YouTube Engine (`app/engines/youtube.py`):**
  - `extract_video_info`: asynchronous metadata extraction returning sanitized title, channel, duration, formatted duration, upload date, view count, `tooLong` flag vs `YT_MAX_DURATION_MIN`, deduplicated video streams filtered up to `YT_MAX_HEIGHT` with approximate MB sizes, and audio format profiles.
  - `download_youtube`: executes yt-dlp in a worker thread with progress hooks mapped to stages (downloading 0–85%, finalizing/transcoding 85–100%), FFmpeg audio transcode (`mp3`, `m4a`, `opus`, `wav`) with custom bitrate, container merging (`mp4`, `webm`), optional thumbnail embedding, metadata tag embedding, FFmpeg post-download trimming (`trimStart`, `trimEnd`), hard file size limit enforcement (`YT_MAX_FILESIZE_MB`), and user cancellation polling.
- **Backend API Endpoints (`app/api/youtube.py`):**
  - `POST /api/youtube/info`: parses canonical URL and returns summarized video metadata.
  - `POST /api/jobs/youtube`: validates admission control and canonical URL, enqueues job to `youtube` class, and returns `202 { jobId }`.
  - Both endpoints are gated behind `ENABLE_YOUTUBE` (returning 503 `TOOL_DISABLED` when disabled).
- **Frontend Server Client & Hooks (`src/features/server/`):**
  - `apiClient.ts`: centralized fetch client attaching `X-Access-Code` from settings and converting HTTP errors to typed `AppError`.
  - `useServerHealth.ts` & `ServerWakeBanner.tsx`: non-blocking server health probe showing calm wake-up banner if server takes $>3\text{s}$ to wake up, retrying every $3\text{s}$ with backoff up to $90\text{s}$, and surfacing offline error.
  - `useJobEvents.ts`: fetch-based Server-Sent Events (SSE) reader supporting headers and falling back to $1.5\text{s}$ polling if SSE stream fails twice.
- **Frontend YouTube State & UI (`src/features/youtube/`):**
  - `youtubeStore.ts`: state machine for YouTube download lifecycle (`idle` $\rightarrow$ `fetching_info` $\rightarrow$ `info_ready` $\rightarrow$ `downloading` $\rightarrow$ `converting` $\rightarrow$ `done` $\rightarrow$ `error`).
  - `YouTubeSkeleton.tsx`: animated skeleton placeholder during info fetch.
  - `YouTubeResultCard.tsx`: metadata header (thumbnail with duration pill, title, channel, views), Video/Audio segmented control, quality and format pills, `tooLong` limit alert with audio-only fallback, collapsed "Advanced options" accordion (trim start/end, embed thumbnail, embed metadata), and primary Download button.
  - `YouTubeProgressCard.tsx`: live progress bar, stage indicator ("Downloading..." / "Transcoding to MP3..."), percentage, and Cancel button.
  - `YouTubeDoneCard.tsx`: "Complete" status badge, filename, formatted size, primary "Save file" trigger, 15-minute expiration notice, and "Download another" action.
  - Home page integration (`src/routes/index.tsx`): wires full YouTube workflow and cleanly hides YouTube interface when `limits.youtubeEnabled === false`.

### 2. What was verified
- **Backend Testing & Quality Gates:**
  - `ruff check app tests`: **0 errors, 0 warnings**.
  - `ruff format --check app tests`: **All 30 source files formatted**.
  - `mypy app tests`: **Strict typing passed with 0 errors across 30 source files**.
  - `pytest`: **34 tests passing in 0.59s**:
    - `test_youtube_url.py`: validated 10 valid URL permutations (youtube.com, youtu.be, shorts, m., music., protocol-less), rejected hostile subdomains, userinfo injection, playlists, channels, and invalid video IDs.
    - `test_youtube_errors.py`: verified error mapping across bot detection, age restriction, live event, private/removed, timeout, and generic failures.
    - `test_youtube_api.py`: verified info extraction endpoint, job creation returning 202, and `ENABLE_YOUTUBE=false` feature flag returning 503 `TOOL_DISABLED`.
    - `test_job_lifecycle.py`: full upload-to-download lifecycle passing with clean temp path isolation.
- **YouTube Smoke Test:**
  - `scripts/youtube_smoke_test.py` executed cleanly against live video ("Me at the zoo") extracting title, 19s duration, and 24 stream formats using yt-dlp 2026.10.26.
- **Frontend Testing & Quality Gates:**
  - `npm run lint`: **0 errors, 0 warnings**.
  - `npm run type-check`: **0 errors** (`tsc --noEmit`).
  - `npm run test`: **18 test suites, 64 tests passing** in Vitest:
    - `youtubeStore.test.ts`: verified state initialization, info loading, `tooLong` forcing audio mode, API error handling, and download start.
    - `youtubeCard.test.tsx`: verified `ServerWakeBanner`, `YouTubeResultCard` mode switching and format rendering, `YouTubeProgressCard` progress bar, and `YouTubeDoneCard` file saving.
  - `npm run build`: Production bundle built cleanly in 2.27s.

### 3. What could not be verified
- Downloading DRM-protected or proprietary encrypted media (outside product scope and strictly rejected by yt-dlp).

---

## Phase 5: Server Document Tools

> *Later changes:* since #55 all five document tools run in the browser, and #56 removed the `pdf2docx` and `pdfplumber` engines below. LibreOffice remains only for old `.doc` and `.ppt` files. See [v0.4.0](#v040-browser-first-release-december-2026).

### 1. What was built
- **Dependencies & Docker Configuration:**
  - Added `pdf2docx`, `pdfplumber`, `openpyxl`, `Pillow` to `apps/api/pyproject.toml` and documented in `docs/THIRD_PARTY.md`.
  - Updated `apps/api/Dockerfile` with `ARG INSTALL_LIBREOFFICE=false`, conditionally installing `libreoffice-writer`, `libreoffice-calc`, and `libreoffice-impress` when set to `true`.
- **Backend Document Conversion Engines (`app/engines/`):**
  - `pdf_to_word.py`: Server engine using `pdf2docx.Converter` to convert PDF documents to Word `.docx` with staged progress tracking and output non-empty validation.
  - `pdf_to_excel.py`: Server engine using `pdfplumber` and `openpyxl` to extract tabular data into multi-sheet `.xlsx` workbooks (one sheet per page containing tables). Detects absence of tables and raises sanitized `NO_TABLES_FOUND` error ("No tables found. Scanned PDFs may need OCR") rather than returning an empty file.
  - `libreoffice.py`: Headless LibreOffice conversion engine executing `soffice --headless --convert-to pdf` with unique per-job profile directory (`-env:UserInstallation=file://.../lo_profile`) to prevent concurrent instance lock collisions, process group management with SIGTERM on 180s timeout (`JOB_TIMEOUT_HEAVY_SEC`), and graceful detection returning 503 `TOOL_DISABLED` when LibreOffice is not installed.
- **Backend Job Runner & API Integration:**
  - Registered server engines in `app/main.py`: `pdf-to-word`, `pdf-to-excel`, `word-to-pdf`, `excel-to-pdf`, and `powerpoint-to-pdf`.
  - Configured job admission classification in `app/api/jobs.py` assigning all server document tools (`pdf-to-word`, `pdf-to-excel`, `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`) to the `heavy` concurrency class (concurrency 1, memory guard).
  - Updated `app/api/limits.py` to return `serverTools: dict[str, bool]` advertising installed engine availability.
  - Updated `app/core/errors.py` error catalogue with `NO_TABLES_FOUND` (422, non-retryable).
- **Golden Test Fixtures & Unit Tests (`apps/api/tests/`):**
  - Generated small golden test fixtures in `apps/api/tests/fixtures/`: `sample_table.pdf`, `sample_plain.pdf`, and `sample_doc.docx`.
  - Implemented `apps/api/tests/test_server_engines.py` verifying golden conversions for `pdf-to-word` (.docx output, valid zip structure), `pdf-to-excel` (.xlsx output, cell verification with openpyxl), `sample_plain.pdf` table rejection (`NO_TABLES_FOUND`), LibreOffice missing binary handling (`TOOL_DISABLED`), mocked subprocess execution with unique profile flags, timeout termination, and full API lifecycle from upload to download.
- **Frontend Server Client & UI Integration (`apps/web`):**
  - `serverConversion.ts`: Client execution module using `XMLHttpRequest` to track upload progress (0–30%), poll job status snapshot (30–95%), support cancellation via `AbortSignal`, and download converted result blob (100%).
  - `queueStore.ts`: Updated to dispatch server-kind tools (`tool.engine.kind === 'server'`) to `runServerConversion`.
  - `errorToView.ts`: Mapped `NO_TABLES_FOUND` to warning alert card with "No tables found. Scanned PDFs may need OCR." and "Try another file" action.
  - `tools.$toolId.tsx`: Enhanced tool view with dynamic server upload size limit, `ServerWakeBanner` integration during cold starts, server offline detection, and tool disabled alert when backend lacks LibreOffice or server capabilities.
  - `serverConversion.test.ts`: Vitest suite covering upload progress, polling completion, error rejection, and AbortController cancellation.

### 2. What was verified
- **Backend Testing & Quality Gates:**
  - `ruff check app tests`: **0 errors, 0 warnings**.
  - `ruff format --check app tests`: **All 34 source files formatted**.
  - `mypy app tests`: **Strict typing passed with 0 errors across 34 source files**.
  - `pytest`: **44 tests passing in 1.19s** (including all 10 Phase 5 golden and server engine tests).
- **Frontend Testing & Quality Gates:**
  - `npm run lint`: **0 errors, 0 warnings**.
  - `npm run type-check`: **0 errors** (`tsc --noEmit`).
  - `npm run test`: **19 test suites, 69 tests passing** in Vitest.
  - `npm run build`: Production bundle built cleanly in 2.30s.

### 3. What could not be verified
- Live LibreOffice binary execution on this macOS developer host (LibreOffice binary is not installed in the local host PATH; verified that the application gracefully returns `TOOL_DISABLED` (503), handles mocked headless execution with unique profile flags, and builds conditionally in Docker via `INSTALL_LIBREOFFICE=true`).

---

## Phase 6: Polish and Hardening

### 1. What was built
- **Accessibility Hardening:**
  - Enforced `@media (prefers-reduced-motion: reduce)` rules in `apps/web/src/styles/globals.css` that eliminate animations, transitions, and smooth scrolling for users requesting reduced motion.
  - Verified consistent `:focus-visible` ring across all interactive controls (buttons, inputs, toggles, chips) using strict 2px accent outline with 2px offset.
  - Verified ARIA semantics across components: `role="progressbar"` with `aria-valuenow`, `aria-valuemin`, and `aria-valuemax` on `ProgressBar`; `role="alert"` on `ErrorAlert`; and explicit `aria-label` descriptors on icon-only buttons (`ThemeToggle`, `DropZone`, `UrlInput`).
- **Performance & Code-Splitting Pass:**
  - Refactored `apps/web/src/features/engines/registry.ts` to utilize dynamic asynchronous engine loaders (`ENGINE_LOADERS`). Heavy browser engines (`xlsx`, `pdf-lib`, `pdfjs-dist`, `heic2any`, `marked`, `@ffmpeg/ffmpeg`) are no longer bundled into the initial page load.
  - Refactored `DataPreviewTable.tsx` to dynamically load `dataEngine` / SheetJS only when previewing data files.
  - Achieved a **75% reduction** in initial JavaScript bundle size (from **1,852 kB** down to **463.9 kB** uncompressed / **146.0 kB** gzipped).
  - Standalone engine bundle report:
    - Initial `index.js`: **463.9 kB** (146.0 kB gzip)
    - `heic2any.js`: **1,352.9 kB** (341.2 kB gzip)
    - `pdfEngine.js` (`pdf-lib`, `pdfjs-dist`): **883.4 kB** (314.3 kB gzip)
    - `dataEngine.js` (`xlsx`): **426.7 kB** (142.5 kB gzip)
    - `textEngine.js` (`marked`, `turndown`): **63.2 kB** (19.8 kB gzip)
    - `ffmpegEngine.js`: **6.96 kB** (2.73 kB gzip)
    - `imageEngine.js`: **1.97 kB** (1.01 kB gzip)
    - `heicEngine.js`: **1.06 kB** (0.69 kB gzip)
    - `index.css`: **52.5 kB** (20.0 kB gzip)
- **Playwright End-to-End Suite (`apps/web/e2e/flows.spec.ts`):**
  - Configured `@playwright/test` with `playwright.config.ts` running against local Vite preview/dev server.
  - Implemented all 5 mandatory end-to-end user flows specified in Section 13:
    1. *Home:* Invalid YouTube URL submission displays actionable `ErrorAlert` ("That doesn't look like a YouTube link").
    2. *All Tools:* Real-time search query filtering ("spreadsheet") and category chip toggling ("Audio").
    3. *Browser Conversion End-to-End:* File upload to `/tools/csv-to-json`, in-browser client execution, and conversion to downloadable JSON.
    4. *Theme Toggle Persistence:* Theme toggle updates DOM class, persists to `localStorage.convertit_theme`, and survives page reloads.
    5. *Mobile Viewport Conformance:* 390px mobile layout verification checking that zero horizontal document overflow occurs on both `/` and `/tools`.
- **Documentation & Operational Tooling:**
  - Authored comprehensive root `README.md` covering product architecture, technology stack, directory structure, development setup, Docker compose profiles, `.env` reference, tool extension guide, yt-dlp update procedures, and smoke testing.
  - Verified `.env.example` has complete coverage and commentary for all configuration variables in Sections 8 and 9.
  - Executed security dependency audits (`npm audit` and `pip-audit`), confirming 0 known vulnerabilities in backend Python dependencies and documenting client-side advisory items.
  - Updated CI workflow in `.github/workflows/ci.yml` to include Playwright browser installation and E2E test execution.

### 2. What was verified
- **Frontend Quality Gates:**
  - `npm run lint`: **0 errors, 0 warnings** (ESLint 9).
  - `npm run type-check`: **0 errors** (`tsc --noEmit`).
  - `npm run test`: **19 test suites, 69 tests passing** in Vitest.
  - `npm run test:e2e`: **5 E2E tests passing in 2.5s** via Playwright.
  - `npm run build`: Production bundle built cleanly with code-split engines in 2.26s.
- **Backend Quality Gates:**
  - `ruff check app tests`: **0 errors, 0 warnings**.
  - `ruff format --check app tests`: **All 34 files formatted**.
  - `mypy app tests`: **Strict typing passed with 0 errors across 34 files**.
  - `pytest`: **44 tests passing in 1.16s**.
  - `pip-audit`: **0 known vulnerabilities found**.

### 3. Final Project Verification Summary
All 7 phases (Phases 0 through 6) of ConvertIt are fully implemented, verified, tested, and documented strictly to the specification in `docs/ANTIGRAVITY_PROMPT.md`.

## Chat with PDF

The Documents catalogue now opens a dedicated chat page. PDF.js reads selectable text and renders cited pages. A browser worker embeds page-local excerpts with quantized MiniLM and caches them in IndexedDB. Search combines embedding similarity with exact query-term matches and selects up to five excerpts. Page references select text from the requested page. Document overviews sample excerpts across the PDF in reading order. Follow-up searches include the preceding user question.

Chunking targets 900 characters with up to 150 characters of overlap. The model tokenizer enforces a 256-token maximum including special tokens. Long sentences are split at word boundaries, with a character-level fallback for unusually long words. Password-protected PDFs require an unlocked copy, and scanned PDFs require OCR before indexing.

The FastAPI endpoint streams answer text, maps provider errors, and releases the light-job slot and upstream connection on disconnect. Tests cover validation, privacy, SSE framing, retrieval, cache reuse, and opening a cited page. The ten-question fixture exercises the real browser model. A production-browser smoke test exercised FastAPI and the OpenAI SDK against a local streaming provider fixture. Live Gemini generation requires a configured provider key.

Verification passed for 75 Vitest tests, six Playwright flows and 66 pytest tests. The expected page appeared in the top five for all ten fixture questions. ESLint, TypeScript, the production build, Ruff, strict mypy and the backend dependency audit also passed.

After switching to Gemini 3.1 Flash-Lite, a live browser check uploaded the handbook fixture, received a streamed answer identifying the blue trail markers, and opened PDF page 10 from its citation.

## Image Editor & Home Page Revamp (PR #21)

YouTube downloads became unreliable on the hosted server (#1), so the home page now leads with a browser-only photo editor. The hero is a photo drop target; four shortcut cards (Passport photo, Crop, Resize, Reduce to KB) open the editor set up for that job. The dropped file is handed over in memory, so refreshing the editor page loses it.

`/tools/image-editor` (`src/tools/image-editor/`) decodes with `createImageBitmap` (EXIF orientation applied; HEIC through `heic2any`; sources above 24 MP are scaled down for mobile Safari's canvas limits). Rotations and flips are baked into a new source canvas so the crop rectangle always stays in source pixels. `CropStage` handles pointer drags on the box and its handles with aspect locking, plus arrow-key nudging. Passport presets for India, US, UK, Schengen, Canada and Australia lock the ratio, output exact pixels at 300 DPI and draw a face-guide oval sized to the middle of each country's head-height range. A print-sheet export tiles copies on a 6×4 in sheet with cut lines. Export binary-searches JPG/WebP quality to fit an optional KB limit and shows a live, debounced size estimate.

The YouTube flow moved unchanged to `/tools/youtube` and is listed in All tools under Video. The e2e suite gained a home → editor upload test and runs the YouTube invalid-URL test on the new route.

## Tool Testing Round & Fixes (PR #22)

Every tool was exercised with generated fixtures (photo-like JPG, transparent PNG, WebP, SVG, WAV, WebM with audio, multi-page PDFs, CSV/TSV/JSON/XLSX, Markdown, HTML), driving the real queue store in the browser and checking each output's bytes: image dimensions and magic bytes, PDF page counts and rotation, ZIP entries, spreadsheet and JSON contents. Server tools were run against the live API with curl. Audio and video tools were additionally checked on the production build by downloading the files.

Fixed:
- **Compress image:** Low/Balanced/High were ignored (every file used 85%); they now map to 90/75/55% quality, Balanced by default. Same-format results that would be larger return the original.
- **SVG to PNG/WebP:** always failed (`createImageBitmap` can't decode SVG); now decoded through an `<img>`, falling back to the viewBox for size.
- **AVIF output:** Chrome silently produced PNG named `.avif`. AVIF is no longer offered as output, and any silent format fallback is reported as an error.
- **PDF to images (#5):** never finished; now renders each page with pdf.js at the chosen DPI, ZIPs multi-page output, and releases the document.
- **Split PDF and Images to PDF (#6):** page ranges (`1-3, 5, 8-`) and Fit (A4 or original size) are honoured; `all` produces one PDF per page in a ZIP; WebP is embedded (JPEG when opaque, PNG with transparency).
- **Data tools:** CSV to JSON honours "First row is header"; Excel to JSON honours the sheet option.
- **Queue:** an engine that returns nothing now fails the item instead of leaving it converting; combined rows say "Included in the file above".
- **Server:** LibreOffice output keeps the upload's name instead of `input.pdf`; PDF to Excel writes CSV when chosen and honours lattice/stream mode.
- **Media:** GIFs are no longer upscaled past the source width; ffmpeg.wasm loads through blob URLs so audio and video tools work on the Vite dev server.
- **Chat with PDF:** provider errors are logged with Google's message and mapped to specific codes. Gemini reports an invalid key as HTTP 400, so it was previously shown as a generic `UPSTREAM_ERROR`.

## Chat with PDF: Model Cache Recovery

On the live site, Chat with PDF could fail permanently with "Could not run the local embedding model": an interrupted or corrupted download stored in Cache Storage (`transformers-cache`) was reused on every attempt, and **Clear stored data** only cleared IndexedDB. Planting a corrupted cache entry reproduced the failure on the live site. The worker now deletes the cached model and retries once with a fresh, uncached download; **Clear stored data** also deletes the model cache; and the error message includes the underlying reason. With the corrupted entry planted, the fixed build recovered and indexed the fixture in under 2 seconds.

Verification: 93 Vitest tests, 7 Playwright flows and 105 pytest tests pass, along with ESLint, TypeScript, Ruff, mypy and the production build.


## v0.4.0: Browser-First Release (December 2026)

Since v0.3.0 the catalogue grew to 64 tools in 8 categories, and every conversion except the YouTube downloader and Chat with PDF moved into the browser. The sections below follow the merged pull requests in order.

## PDF Editor, Signature Upload and Responsive Layout (PR #50, #51)

Organize PDF grew into one **PDF Editor** (#44): PDFs and JPG/PNG/WebP images share one page grid labelled by file, with drag-and-drop reorder, rotate and delete, and saving as one PDF, only the selected pages, or one PDF per page in a ZIP. Merge, Split, Rotate, Remove Pages, Organize and Images to PDF were removed (40 → 35 tools); their old URLs redirect through `TOOL_REDIRECTS`. Search now ranks an exact keyword phrase ("jpg to pdf") first. The editor has its own page, so these jobs can no longer be steps in a chained conversion.

Sign PDF gained an **Upload** tab: a transparent PNG is used as is, and a photo or scan of a signature on paper has the paper removed in the browser (`signatureCleanup.ts`, per-tile paper brightness, no model download). The header, page and footer now grow to 1600px, with two-column converter pages from 1024px (#49). PR #51 updated the Sign PDF copy and marked OCR PDF popular so the home grid has two full rows; a test keeps the popular count a multiple of 12.

Verification: 149 Vitest tests; new Playwright flows for the PDF Editor and signature upload.

## YouTube Cookie Isolation (PR #40)

yt-dlp writes cookies back when it closes, which failed against a read-only Render secret mount. Each operation now reads `YT_COOKIES_FILE` into its own in-memory stream, so the mounted file stays unchanged and concurrent operations don't share state. `GET /api/health` reports `ytCookiesFileAvailable` without exposing the path or values.

Verification: 112 pytest tests, including a regression test of yt-dlp's real write-back with two instances.

## Background Removal with ORMBG and Passport Backgrounds (PR #53)

MODNet was replaced by **ORMBG** (`onnx-community/ormbg-ONNX`, Apache-2.0), an ISNet model trained on people with 1024px input, for cleaner edges around hair. The worker downloads one variant: fp16 on WebGPU with `shader-f16`, fp32 on other GPUs, 8-bit on the CPU. If a GPU loads the model but can't run it, `bgRemovalClient.ts` restarts the worker on the CPU and retries once. Passport mode in the Image Editor gained a **Background** panel (white, off-white, light grey, light blue or a custom colour) with a default per country. `chat-assets.mjs` now streams model downloads to disk.

## Home Page Takes Any File (PR #54)

The home page accepts any file (drop, choose or paste, one or several) and lists the actions that fit, with the best one highlighted: Compress, Edit pages and Sign for a PDF; Compress, Resize and the editor's Passport photo, Crop and Reduce to KB for a photo; Merge for several PDFs. Choosing an action opens the tool with the files loaded, through the queue or an in-memory handoff. It also shows recently used tools, category tiles with live counts, and the two server tools under "Also available, using our server".

Verification: 155 Vitest tests, including `tests/home/fileActions.test.ts`.

## Office and PDF Documents in the Browser (PR #55, #56)

Word, PowerPoint and Excel to PDF and PDF to Word and Excel moved off the server:

| Tool | Before | Now |
|---|---|---|
| Word to PDF | LibreOffice | docx-preview → page images + hidden text layer |
| PowerPoint to PDF | LibreOffice | @aiden0z/pptx-renderer → same |
| Excel to PDF | LibreOffice | ExcelJS (styles) + SheetJS (number formats) → same |
| PDF to Excel | pdfplumber | Ruling-line table detection on pdf.js (lattice/stream, XLSX/CSV) |
| PDF to Word | pdf2docx | pdf.js text → paragraphs, headings, bold, italic → docx |

Office output is one sharp image per page (about 190 dpi) with invisible text on top, so the PDF stays searchable and downloads in one click, in batches and in chains. Old binary `.doc` and `.ppt` files can't be read in a browser; a new `serverFallback` setting sends just those to the server's LibreOffice, with a notice and a "Server" tag on those rows.

PR #56 then removed the server's PDF to Word and PDF to Excel engines and the `pdf2docx`, `pdfplumber` and `openpyxl` dependencies (and the AGPL PyMuPDF that pdf2docx pulled in). LibreOffice and the three Office engines stay for `.doc`/`.ppt`; a new API test uploads both through `/api/jobs/convert`.

Verification: 166 Vitest tests; `e2e/office-in-browser.spec.ts` drives each tool with every off-device request blocked; 109 pytest tests after #56.

## Static Page per Tool (PR #73)

A Vite build plugin writes `dist/tools/<id>/index.html` for every tool, with its own title, description, canonical link and Open Graph and Twitter tags, plus pages for `/` and `/tools`, pages for redirected ids, `sitemap.xml` and `robots.txt` (site address from `SITE_URL`). The tab title follows the page in the app. The service worker caches each page under its own path.

## Instant-Tool Template (PR #72)

`src/tools/instant/InstantToolPage.tsx` is one shared page for tools where you type, paste or open a file and see the result as you go (stats grid, or text blocks with Copy and Download). A new instant tool is a registry entry with `engine: { kind: 'browser', id: 'instant' }`, one module exporting `InstantTool`, and one loader. First tools: **Word & Character Counter** (`Intl.Segmenter`, reading and speaking time) and **Case Converter** (nine cases, identifier cases line by line).

Verification: 182 Vitest tests and 34 Playwright tests.

## Office Fonts and Better PDF to Word / Excel (PR #74)

Carlito and Caladea (SIL OFL 1.1) are bundled and registered as Calibri, Calibri Light and Cambria for the Office engine only. PDF to Word now keeps text colours, pictures, ruled tables (from PDF to Excel's lattice detector) and letter-spaced headings, and reads wide two-column pages column by column. PDF to Excel's stream mode joins touching words and leaves ordinary text out; "no tables found" points to OCR PDF.

## Mediabunny Media Engine (PR #75)

Audio Converter, Video Converter, Video to GIF and Extract Audio run on **Mediabunny** (MPL-2.0) with the browser's WebCodecs encoders: about 200 KB gzip on first use instead of ffmpeg.wasm's 32 MB. MP3, FLAC and Firefox AAC use encoder add-ons, registered only when the browser lacks the codec; Ogg output is Opus. gifenc writes GIFs. ffmpeg.wasm loads only when Mediabunny can't read the container (AVI, WMA, AIFF), drops a needed track, or fails partway. Engine ids became `media-audio` / `media-video`. In Chrome on Apple Silicon, a 30-second 720p MP4 to WebM took 3.4 s instead of 92.7 s.

Verification: 179 Vitest tests; `e2e/media-in-browser.spec.ts` checks output headers and that ffmpeg is not requested.

## Command Palette, Favourites, 8 Categories and Badges (PR #76)

Eight categories (PDF, Images, Video & Audio, Documents, Data, Text, Files & Security, Utilities); a tool can appear in more than one (`alsoIn`). All tools gained a "Works with" filter and sorting, and every tool page lists related tools. Cards and tool pages show "Runs in your browser" or "Uses our server", and the home page counts the tools that never upload a file. ★ favourites live in localStorage. ⌘K / Ctrl+K opens a command palette on every page with ranked results, a typo-tolerant fallback and actions (theme, shortcuts, clear stored data); `?` opens a shortcuts dialog.

Verification: 239 Vitest tests and 47 Playwright tests (`e2e/discovery.spec.ts`).

## Repo Hygiene: License, Dependabot, PWA Updates, Accessibility, Streaming ZIP (PR #77)

MIT `LICENSE` (#70). Dependabot for npm, pip and GitHub Actions, and blocking CI audits: `npm audit --audit-level=high --omit=dev` and `pip-audit --skip-editable` (#31). A new service worker waits and the tab offers "A new version of ConvertIt is ready"; an offline banner explains what still works (#33). `e2e/accessibility.spec.ts` runs axe in light and dark, which led to contrast fixes (#32). Download all streams a stored ZIP with fflate, straight to disk where `showSaveFilePicker` exists (#30). CI now builds before the e2e step, because the PWA tests serve the build.

Verification: 250 Vitest tests and 64 Playwright tests.

## 25 New Browser Tools (PR #85)

Every group lives in its own files under `groups/` folders (registry, engines, instant tools, pages, icons), so adding a tool doesn't touch the shared lists.

- **PDF (#65):** Add Watermark, Add Page Numbers, Flatten PDF Form, PDF Metadata, Extract PDF Images, Markdown to PDF.
- **Images (#66):** Image metadata viewer, Redact image, Watermark image, Favicon generator, Image to ICO, Signature extractor.
- **Data and text (#67):** JSON Formatter, YAML ⇄ JSON, Text Diff, Text Cleaner, CSV & Excel Viewer.
- **Files and utilities (#68):** Create ZIP, Extract ZIP, File Hash & Checksum, QR Code Generator, Base64 Encode & Decode.
- **Video and audio (#64):** Trim Video (fast cut without re-encoding, or exact cut), Compress Video (target size or quality, optional resolution cap), Trim Audio (waveform, fades).

A skip link was added to every page, and `e2e/keyboard.spec.ts` tabs through every tool page checking visible, named, focus-ringed stops. New dependencies: `yaml`, `diff`, `qrcode`. PDF watermark, page numbers and the Markdown to PDF text layer use Helvetica, so only Latin text is selectable there.

Verification: 367 Vitest tests and 208 Playwright tests.

## Dependency Updates (PR #78, #81, #86)

PR #86 took over three failing Dependabot PRs: the minor/patch group, Vitest 3 → 5 and openai 3 (built on `httpx2`, so `chat.py` checks `httpx2.TimeoutException`). Vercel skips preview builds for Dependabot branches, and Dependabot skips the Tailwind 4 and react-hooks 7 majors, which need their own planned PRs. #78 (GitHub Actions) and #81 (jsdom 31) merged as they were.

## Logo Watermarks (PR #87)

Watermark image and Add Watermark (PDF) gained a **Watermark type**: Text, or Logo or image. A new `image` option type shows a thumbnail with Change and Remove, accepts PNG, JPG, WebP, SVG or GIF up to 5 MB, and is never saved to presets or history. PDFs embed only PNG and JPEG, so other logos are redrawn as PNG first. Options now hide when the option they depend on is hidden. This closed #65 and #66.

Verification: 372 Vitest tests and 210 Playwright tests.

## EPUB Tools (#35)

Two tools in the browser, in the Documents and Text categories:

- **EPUB Converter:** EPUB to Markdown, HTML or PDF. The EPUB (a ZIP) is read with fflate, chapters follow the reading order, and pictures are kept. Markdown with pictures comes as a ZIP with an `images` folder. PDF uses the Markdown to PDF layout (A4 or Letter, serif or sans). Books whose `encryption.xml` lists anything other than font obfuscation are DRM-protected and get a clear error.
- **Markdown to EPUB:** an EPUB 3 book with one chapter per top-level heading, with title, author and language options.

Verification at v0.4.0: 381 Vitest tests in 46 files, 220 Playwright tests and 109 pytest tests pass.

## Dependency Updates (December 2026)

Main's blocking `npm audit` turned red when a zip-slip advisory landed on `unzipper`, which ExcelJS pins; every Dependabot PR failed with it. Overrides move ExcelJS to `unzipper` 0.12.5 and `uuid` 11.1.1. This PR also takes the open majors: Vite 8, `@vitejs/plugin-react` 6 (which needs Vite 8), and `lucide-react` 1, which dropped brand icons, so YouTube Downloader now uses `SquarePlay`. It adds what ESLint 10 (#98) needed: `@eslint/js` as its own package, `eslint-plugin-react-hooks` 7, and `{ cause }` on two rethrown errors. `baseUrl` is gone from `tsconfig.json`. TypeScript 7 (#99) is held back until typescript-eslint supports it, and jsdom stays on 31.0 (see ROADMAP, Maintenance).

Dependabot minor and patch PRs now merge themselves: `.github/workflows/dependabot-automerge.yml` approves them and turns on GitHub auto-merge, which squash-merges once **Frontend (Web)** and **Backend (API)** pass. A failing check leaves the PR open. Major bumps get a comment and wait for a person. This needs "Allow auto-merge", "Allow GitHub Actions to create and approve pull requests" and those two required checks on `main`.

## Device-Specific Interface

The interface now matches the device it runs on. `src/lib/device.ts` detects the system (User-Agent Client Hints, else the user agent; an iPad asking for the desktop site still counts as iOS) and whether there is a mouse or trackpad (`(any-pointer: fine)`, which updates live).

- **Shortcuts:** ⌘K and ⌘V on Mac, iPhone and iPad; Ctrl+K and Ctrl+V on Windows, Linux, ChromeOS and Android. Phones and tablets without a mouse or trackpad show no shortcut hints, no palette key legend and no "Keyboard shortcuts" link.
- **Wording:** touch-only devices see "Choose … from your device", "Add more …" and "Choose a … file" instead of drag-and-drop and paste instructions. The PDF Editor and image editor drop the mouse and arrow-key instructions there.
- **Copy buttons** fall back to a hidden text field where the Clipboard API is missing or blocked.

Also: the EPUB axe check waits for colour transitions to finish, and three files that #106 had restyled with Prettier defaults are back in the repo's style (the repo has no Prettier config).

Verification: 395 Vitest tests and 225 Playwright tests, including Pixel 7 and Mac user-agent checks, plus a manual check in the browser at phone and desktop sizes.


## Image Tools, Resize by Pixels, SVG Optimizer and Social Resizer (#90, #102, part of #93)

Ten new image tools, all in the browser:

- **Remove white background:** a solid background (detected from the edges, or white, black or a custom colour) becomes transparent, with tolerance and an edge-softening band. By default only background touching the edges goes, so white inside a logo stays. Soft edges lose the background's tint.
- **Stitch images:** stacked, side by side or in a grid, matched to the same width or height, with a gap and background colour. The result is scaled down to fit 16,384 px a side and 40 megapixels.
- **Split image:** a grid (for example 3 × 3 for Instagram) or N carousel slides, as a ZIP of tiles.
- **Border & rounded corners:** rounded corners, a circle crop or a plain border, with border width and colour.
- **GIF maker:** up to 100 images into an animated GIF (gifenc), with frame delay, width and looping.
- **Compare images** (its own page): a slider that you can drag with mouse, touch or keyboard, side by side, and a difference view with a threshold and a PNG download.
- **Colour palette:** the main colours (median cut) as swatches with copyable hex and RGB, a CSS variables file and a PNG strip.
- **Image to Base64:** a data URL, an `<img>` tag and a CSS background, with a note when the file is large.
- **SVG optimizer** (#93): svgo 4's browser build with the default preset, scripts and event handlers removed, and before and after sizes. Previews are `<img>`, and the "before" preview has its scripts removed as well.
- **Social media image resizer** (#93): 13 platform sizes, cropped to fill (with a focus) or fitted on a background.

**Resize Image (#102)** gains a Percentage or Pixels mode. In pixels mode, width and height fill in from the first image, the aspect-ratio lock starts on, and a live line shows "1200 × 800 px → 600 × 400 px". In a batch with the lock on, the side you typed applies to every image and each keeps its shape; with it off, every image becomes exactly W × H. Empty, zero, negative, fractional and oversized values show a message and disable Convert. The same controls appear in chained steps. A chained step starts from the file's size only while the steps before it keep that size. Mode, sizes and lock are saved in presets and recent conversions.

**Untrusted images:** `limits.ts` reads the size from PNG, JPEG, GIF, WebP and BMP headers before decoding and refuses anything over 200 megapixels. Outputs are capped at 16,384 px a side and 40 megapixels.

**Phones and tablets:** the new tools say "Choose" rather than drag and drop. They fit a 375 px screen without sideways scrolling. On touch screens, option fields use 16 px text so iPhone Safari doesn't zoom in. Downloads use blob links, which work on iOS Safari.

**Dependencies:** svgo 4.1.0 (MIT). An override moves its `css-what` to 8.1 and `css-select` to 7, which fixes three moderate selector advisories.

Verification: 461 Vitest tests in 49 files, and 15 Playwright tests for these tools (desktop and Pixel 7), each checking the downloaded file. The full Playwright suite (269 tests), lint, type-check, build and `npm audit --audit-level=high --omit=dev` pass. Each tool was also checked by hand in the browser at desktop and phone widths, with no new console errors.

## Faster CI

Measured first: the browser tests are about 760 seconds of work and already kept all 4 cores of one runner busy, so the web check took 4–5.5 minutes.

- The Playwright tests now run on 3 machines at once (`--shard=N/3`), and `fullyParallel` is on so one large file (the axe checks are 86 tests) can spread across workers and shards. The tests share no state.
- Lint, type-check, Vitest and the npm audit run on their own machine.
- The checks read "Frontend · lint, types, unit tests", "Frontend · browser tests 1 of 3" (to 3 of 3) and "Backend (API)". The required **Frontend (Web)** check is a summary: it shows as "Expected" while the Frontend jobs run, then passes only if every one passed, so branch protection is unchanged.
- From #111: PRs cancel their own outdated runs, the Playwright browser is cached, and PRs that don't touch `apps/api` skip the Docker build.

## PDF Tools: Editor Actions, Forms, Crop, Redact, Compare and More (#89)

Eleven new PDF tools and three PDF Editor actions, all in the browser:

- **PDF Editor:** Duplicate selected, Reverse order (or reverse only the selected pages among themselves) and Keep odd / even pages. They work on the current order, and copies are removed with their file.
- **Header & Footer:** text in any of six slots, with `{page}`, `{pages}`, `{file}` and `{date}` (three date styles), a first number and an option to leave a cover page blank. Add Page Numbers now places its text through the same code (`headerFooter.ts`).
- **Fill PDF Form** (its own page): text, checkbox, dropdown, list and radio fields beside a live preview, with an optional flatten. Read-only fields are left alone, and maximum lengths are respected. A character the form's font can't show is reported with the field's name. An XFA form is removed so every reader shows the answers.
- **Text to PDF** and **HTML to PDF:** both are typeset by Markdown to PDF's engine, which now also does A5, Legal, monospace and three margin widths. HTML goes through a stricter sanitiser: no scripts, styles, forms, frames, media or event handlers; `javascript:`, `vbscript:` and `data:` links are removed even when the scheme hides control characters; only embedded `data:image/` pictures keep a source. The Playwright test checks that no request leaves the machine.
- **Crop PDF** (its own page): drag the crop area or type each edge, or detect the white margins (the union over up to 40 sampled pages). There is also an automatic mode that trims each page to its own content. It applies to all pages, the current page or a range, and sets the CropBox, so the crop can be undone.
- **Resize PDF Pages:** fit pages to A3, A4, A5, Letter, Legal or Tabloid (auto, portrait or landscape), or add a margin around each page. **N-up PDF:** 2, 4, 6 or 9 pages per sheet, across or down, with gap, margin and borders. Pages are drawn as vector form XObjects, so text stays selectable, and rotated pages come out upright.
- **Merge Front & Back Scans:** fronts and backs from a scanner without duplex, interleaved in reading order. Backs scanned last page first are reversed, and a page-count mismatch is reported.
- **Redact PDF** (its own page): draw boxes with mouse or finger. Pages with boxes are rendered at 150 or 220 dpi with the boxes burned in and rebuilt as images in a new PDF. Other pages keep their text, but before they are copied, their links, comments and form widgets are removed or flattened. This matters because pdf-lib's `copyPages` follows every reference: without it, a table-of-contents link could carry the original text of a redacted page into the file. A unit test reproduces that leak. Metadata, bookmarks, attachments and the form are not carried over. The page warns that redacted pages lose selectable text.
- **Compare PDFs** (its own page): the original and changed PDFs page by page, with changed pixels in red, a word-level text comparison (the Text Diff engine), a filter for changed pages and a PDF of the differences. On phones it renders smaller and stops at 80 pages (300 on desktop).
- **Change PDF Password:** change or remove the open password, and limit printing, copying and editing (AES-256, qpdf WASM), with an optional permissions password (otherwise a random one). Password fields are masked and never saved in presets. A wrong current password is told apart from a file qpdf can't rewrite.

**Phones and tablets:** Crop, Redact and Compare use pointer events, so they work with touch. Help text changes on touch screens (no "drag and drop" or "right-click"). Pages render at the width of the screen, at most 2× pixel density. Downloads stay valid for 60 seconds so iOS Safari can save them. A new `mobile` Playwright project runs the PDF tests on an emulated Pixel 7, including drawing a redaction box with a finger.

**Reviews:** the security review found the redaction leak above, which is fixed and tested. The code review found a stuck progress line in Compare PDFs and a spinner that never ended in Fill PDF Form for PDFs without fields. It also found that kept pages in Redact PDF lost their form answers when Helvetica couldn't redraw a field, plus three smaller messages. All are fixed.

**Dependencies:** none added.

Verification: 526 Vitest tests in 50 files (65 for these tools, covering encrypted, damaged and 500-page PDFs) and 15 Playwright tests for these tools, run on desktop and on a Pixel 7. Each Playwright test checks the downloaded PDF. The full Playwright suite (332 tests, including the keyboard pass and axe scans), lint, type-check, build and `npm audit --audit-level=high --omit=dev` pass. Each custom page was also checked by hand at desktop and iPhone widths, with no console errors.

## Data, Text and Utility Tools (#91, #93)

Thirteen new tools, all in the browser:

- **XML ⇄ JSON:** the browser's own XML parser. Attributes become `@name` keys (or are left out), text becomes `#text`, and arrays are used for repeated elements or for every element. Invalid XML is reported with its line and column. Documents that declare their own entities (`<!ENTITY`) are refused, so a "billion laughs" file can't use up memory, and nothing is ever fetched. Namespace declarations survive the way back to XML.
- **CSV Cleaner:** its own RFC 4180 reader, which keeps every cell as written ("007" stays "007"). It detects the delimiter and can save with another one (comma, semicolon, tab or pipe). It trims cells, pads ragged rows, removes empty rows and columns, removes duplicate rows (the header is kept), and merges or splits columns. **Pipe** is also added to Excel to CSV and JSON to CSV, and CSV to Excel accepts `.psv`.
- **Merge or Split Spreadsheets:** CSV, TSV, XLSX and XLS files stacked into one sheet (columns matched by header, optional source column), gathered into one workbook, or split one sheet per file into a ZIP. Blank and repeated headers stay separate columns, and ZIP names never collide.
- **JSON Diff:** added, removed and changed values with paths such as `$.tags[1]`, ignoring key order, with an option to ignore array order. A CSV table and a JSON report.
- **Find & Replace:** plain text or regular expressions, case and whole-word options (Unicode-aware for plain text), `$1` and `$<name>` in replacements, a match count and a marked preview. Searches run in a Web Worker with a 2-second limit: a catastrophic pattern such as `(a+)+$` is stopped with a message, and a newer keystroke cancels the older search, so the page never freezes.
- **Markdown Editor** (its own page): side-by-side editor and live preview (Write and Preview tabs on phones), the draft kept in this browser, and Save .md, Save HTML (a standalone page with a strict Content-Security-Policy) or Save PDF (Markdown to PDF's engine). The preview uses the same sanitiser as Markdown to PDF; task-list boxes now show as ☑ and ☐ in both.
- **Encrypt & Decrypt Files** (its own page): AES-256-GCM with a key from PBKDF2-HMAC-SHA-256 (600,000 iterations, a random 16-byte salt and 12-byte IV per file). The `.cvte` format is documented in `fileCrypto.ts`: magic, version, KDF id, iterations, salt and IV, all authenticated as associated data, so a wrong password and a changed file both fail cleanly. Iteration counts outside 100,000–10,000,000 are refused. The original file name is stored inside the encryption. A warning says a lost password can't be recovered.
- **File Type Detector:** reads the first 4 KB (and the last 64 KB of a ZIP) to name about 60 formats, including DOCX, XLSX, EPUB and APK inside ZIPs and HEIC, AVIF and MOV by their brand, and says whether the extension agrees. The home page uses the same check: a dropped `photo.jpg` that is really a PNG gets a note with a link to the detector (or to Decrypt for `.cvte` files). Text files are never called misnamed just because of how they start.
- **QR Code Scanner** (its own page): a picture (drop, choose or paste) or the back camera (`facingMode: environment`), scanning a few frames a second and stopping at the first code. BarcodeDetector where the browser has it, jsQR elsewhere. Links are shown with their host and are never opened automatically; only http and https become links. Wi-Fi codes show network, security and password. A blocked or missing camera gets a clear message.
- **Password Generator** (its own page): passwords of 8–128 characters from chosen sets (optionally without look-alikes), or passphrases of 3–20 words from the BIP-39 English list (6 by default, about 66 bits), with strength in bits. Every choice comes from `crypto.getRandomValues` with rejection sampling, so there is no modulo bias.
- **URL Encode & Decode:** component or whole-URL encoding, decoding with an optional `+` as space, the URL's parts and a table of its query parameters.
- **JWT Decoder:** header, payload and signature, with exp, nbf and iat in local time and relative ("in 3 hours"). It always says the signature is not verified and warns about `alg: none`. It also reads tokens pasted with "Bearer".
- **Timestamp Converter:** Unix seconds, milliseconds, microseconds or nanoseconds (guessed by size) or a date text, to ISO 8601, relative time, the device's own local time and a table of time zones (any IANA zone can be added). The device's zone is shown under its current name (Chrome reports India as "Asia/Calcutta"), and a device in UTC gets a single "UTC (yours)" row. The tests pin the time zone and pass in UTC (as on CI) and in Asia/Kolkata.

**Phones and tablets:** custom pages use the shared device helpers, so touch screens never see "drag and drop" or keyboard-shortcut wording. Copy buttons fall back to a hidden text field where the Clipboard API is missing, and downloads keep their link for 60 seconds so iOS Safari can save them. The Markdown editor and Find & Replace work with a phone keyboard. Every new page fits a 375 px screen.

**Reviews:** the security review found nothing that met its bar. The code review found ten problems, all fixed with tests:
- The CSV Cleaner overflowed the stack on files of more than about 150,000 rows.
- The camera could stay on if the page was left while the permission prompt was open.
- Markdown files starting with "[" and RSS feeds were called misnamed, and a CSV starting with "BMI" looked like a BMP.
- Namespaced XML did not convert back to valid XML.
- Blank or repeated sheet headers lost columns when sheets were merged, and split sheets could get the same ZIP name.
- Smaller issues in Encrypt, Find & Replace and the Timestamp Converter.

**Dependencies:** jsqr 1.4.0 (Apache-2.0) and @scure/bip39 2.5.0 (MIT).

Verification: 617 Vitest tests in 52 files, 91 of them for these tools. They cover encryption round trips, wrong passwords, a changed salt, IV, iteration count, ciphertext or tag, and truncated files; entity declarations and invalid XML; and catastrophic patterns stopped by the time limit. There are also 29 Playwright tests for these tools (18 on desktop, 11 on an emulated Pixel 7), including the QR camera path with both BarcodeDetector and jsQR and a blocked camera, each checking the output or the downloaded file. The full Playwright suite (400 tests, including the keyboard pass and axe scans), lint, type-check, build and `npm audit --audit-level=high --omit=dev` pass. Each tool was also used by hand in the browser at desktop and phone widths, with no console errors.

## Video, Audio, Transcription and Subtitles; Client IP on Render (#92, #19, #10)

Eight new tools, all in the browser, plus YouTube subtitles on the server:

- **Crop & Rotate Video** (its own page): drag a crop on the preview (corner handles, move, or draw; touch works too), or set X, Y, width and height; presets for 16:9, 9:16, 1:1 and 4:5; rotate left or right, flip horizontally or vertically; cap the size at 1080p, 720p or 480p. The preview shows the frame rotated and flipped the way the export will look. Rotation is written into the pixels, not as metadata that some players ignore.
- **Remove Audio from Video:** the video track is copied as it is, so nothing is re-encoded.
- **Change Speed:** 0.25× to 4× for video or audio. "Keep the pitch" uses a WSOLA time-stretcher (40 ms frames, a search for the best overlap); without it the sound is resampled like a tape. Sped-up video keeps at most 60 frames a second.
- **Volume & Normalise:** a gain in dB, or normalising to −14, −16 or −23 LUFS. Loudness is measured with BS.1770 (K-weighting, 400 ms blocks, absolute and relative gates), and the gain is lowered if it would push peaks over −1 dBFS. Gain mode rounds off peaks with a soft knee from −3 dBFS that never passes −1 dBFS, instead of clipping them. Video is copied untouched.
- **Merge Audio** (its own page): files in the order you choose, with an equal-power crossfade of up to 10 seconds, saved as MP3, WAV, M4A or OGG. Files the browser can't decode (AIFF in some browsers, WMA) go through ffmpeg.wasm first.
- **Frame Extractor** (its own page): the current frame, one frame every N seconds as a ZIP (up to 600), or a contact sheet with up to 10 × 10 thumbnails and their times, as PNG or JPG.
- **Screen Recorder** (its own page): a screen, window or tab with optional system or tab sound and microphone (mixed with Web Audio when both are on). The recording format is chosen with `MediaRecorder.isTypeSupported`; a recording, or any WebM or MP4 you open, can be trimmed on a timeline and saved as WebM or MP4. Phones and tablets, which can't capture the screen, get a clear message and can still open and trim a recording. The page explains which browsers share system sound.
- **Transcribe Audio & Video** (its own page): Whisper tiny (multilingual, 8-bit, 41 MB) runs in a Web Worker with transformers.js, loaded from this site and cached like Chat with PDF's model. Audio is decoded to 16 kHz mono in 5-minute windows, so long files don't need all their samples in memory at once. You can pick the language or let Whisper detect it, and translate into English. Export TXT, SRT or VTT, or copy the text. Phones and tablets get a memory warning for files over 20 minutes. Nothing is uploaded.
- **YouTube subtitles and chapters** (on the YouTube page, server): `POST /api/youtube/captions` lists uploaded subtitles, auto-captions and their translations, and chapters; `POST /api/youtube/subtitles` returns one track as timed cues (YouTube's json3 format, overlaps clipped), which the browser saves as SRT, VTT or TXT with the same code as Transcribe. Chapters save as TXT or SRT. The language list starts with an upload in the visitor's language, then the video's own.

**Left out of #19:** a Gemini summary of transcripts. It would send the transcript to a server, while Transcribe promises everything stays on the device, and the chat endpoint is built for answering from PDF excerpts with citations. A summary would need its own endpoint and prompt.

**Client IP behind Render (#10):** requests reach the API through Cloudflare and Render's proxy, so `X-Forwarded-For` arrives as "client, Cloudflare edge" and the client is 2 entries from the right. `TRUSTED_PROXY_HOPS` now defaults to 2 when Render's `RENDER` variable is set and 0 elsewhere. A header with fewer entries than that falls back to the socket address instead of trusting its first, client-written entry. Polling, progress streams, `/api/health` and `/api/limits` don't count against the per-minute limit. On Render, nothing needs setting; if `TRUSTED_PROXY_HOPS` was set by hand, remove it or set it to 2, then check that the `job_enqueued` log shows different `client_ip` values for two networks.

**Security:** the new endpoints check `ENABLE_YOUTUBE` and the access code like the downloader. The video URL is rebuilt as a canonical watch URL; the language must match a strict pattern and is only used to look up yt-dlp's own result, never as an option. The caption file must be an https URL on youtube.com and is capped at 5 MB, 20,000 cues and 300 tracks. The security review found nothing that met its bar.

**Code review and live testing** found and fixed:
- Cancelling a transcription left the decoder open.
- Change Speed could drop the last moments of AAC or Opus audio.
- The frame extractor's fallback could repeat frames.
- A trim made while a recording was still loading was reset.
- Gain mode clipped peaks.
- The subtitle language defaulted to German on an English video.
- Five smaller issues.

**Dependencies:** none new. The Whisper tiny model (Apache-2.0) is in `docs/THIRD_PARTY.md`.

Verification: Vitest covers the time-stretcher (pitch kept on a 440 Hz sine, no clicks), resampler, loudness meter, crossfade joiner, crop and rotate maths, caption formats, frame timing, recorder formats and the Whisper audio preparation (62 tests in two files). pytest covers proxy hops 0, 1 and 2, spoofed and short headers, the Render default, separate buckets, exempt routes, the caption parser, language and URL checks, size caps and error mapping (170 in all). Playwright adds 34 tests on desktop and an emulated Pixel 7. They check the real output files: dimensions after cropping and rotating, no audio track after Remove Audio, durations after speed changes and merges, loudness after gain, PNG sizes and ZIP entries, a recording made from a stubbed screen, Whisper transcribing a spoken clip, cancel and rerun, and subtitles with a mocked server. Each tool was also used by hand with a 720p H.264/AAC video and a spoken AAC clip, at desktop and 375 px widths, with no console errors, including live YouTube subtitles through a local API.

## P3 Image Tools and the Image Extender (#94, #120)

Four new tools, all in the browser, each with a **live preview**: the first queued photo is drawn with the current settings on a small copy, and the saved files are made from the full-size photos with the same code (`features/engines/image/pipeline.ts`, `components/tool/LivePreview.tsx`). They work on several photos at once and can be chained.

- **Photo Filters:** black and white, sepia or invert, plus brightness, contrast and saturation. The maths is done on the pixels (the canvas `filter` property is too new in Safari).
- **Add Text to Image:** a caption in sans, serif, mono or handwriting, sized as a share of the photo, in seven positions, with an optional box (see-through or solid) and an outline in black or white, whichever stands out. Long text wraps and shrinks to fit. The text is only drawn with `fillText`; control characters and bidi overrides are removed and it is capped at 300 characters.
- **Screenshot Beautifier:** six gradients, white, black, transparent or a custom colour behind the screenshot; padding, rounded corners, a soft or strong shadow and an optional light or dark window frame.
- **Image Extender (#120):** fits the whole photo into a Story (1080 × 1920), a portrait post (1080 × 1350), a square or a custom ratio, using the Social Media Image Resizer's presets, without cropping. The space is filled with a blurred and slightly dimmed copy of the photo, mirrored edges, the colours of the photo's edges fading outwards, or one colour. The photo sits at the top, centre or bottom (left, centre or right). Saves JPG, PNG or WebP. Tested on an emulated Pixel 7.

**Image Converter (gap sweep, #121):** saves AVIF (libavif via `@jsquash/avif`, in a worker), GIF (gifenc, transparency kept) and BMP (24-bit); opens GIF (first frame), BMP, TIFF (`utif2`, first page) and HEIC (the browser's decoder, or heic2any). AVIF opens with libavif where the browser can't.

**AI fill (#120 Part 2): tried and not shipped.** MI-GAN (28 MB) and LaMa (208 MB) were run with onnxruntime-web on three real photos at 4:5 and 9:16. MI-GAN invented objects and seams in every case; LaMa gave one usable 4:5 result out of three and failed at 9:16, and needs about 1.4 GB of memory and 5–18 s a photo. Numbers and details are in the issue comment.

**Security:** untrusted pictures are size-checked before decoding (#118): the check now reads TIFF directories, HEIC and AVIF `ispe` boxes (also when the meta box comes after the picture data; a HEIF with no size is refused) and the first GIF frame. TIFF files are checked for looping or nested directories, fields claiming more data than the file holds and oversized tiles before utif2 reads them, and are decoded in a worker that is stopped on cancel or after 60 seconds, capped at 40 megapixels. Each AVIF encode or decode gets its own worker, ended afterwards.

**Code and security review** found and fixed: utif2 could hang on a TIFF whose directory points at itself or a field claiming billions of values; a HEIC with its meta box after the picture data got past the size check; GIFs with a first frame larger than the screen did too; the AVIF worker was never ended; a GIF could mark an opaque colour transparent; a non-numeric beautifier setting gave an empty picture; the preview kept a stale picture after an error.

**Dependencies:** `@jsquash/avif` 2.1.1 (Apache-2.0; libavif, libaom and dav1d are BSD-2-Clause) with `wasm-feature-detect` (Apache-2.0), and `utif2` 4.1.0 (MIT) with `pako` 1.0.11 (MIT and Zlib). All in `docs/THIRD_PARTY.md`.

Verification: 25 new Vitest tests (header parsing for TIFF, HEIC and AVIF and the bombs they could hide, TIFF structure checks, BMP and GIF encoding, filter maths, caption cleaning and wrapping, beautifier geometry, extender sizes, placement, blur and edge colours, registry and search). 8 new Playwright tests, each run on desktop Chrome and an emulated Pixel 7, check the downloaded files' sizes and pixels (a non-empty fill above and below the photo, mirrored rows, edge colours, AVIF/GIF/BMP output, TIFF and HEIC input, a refused TIFF bomb and a looping TIFF). The full Playwright suite, lint, type-check, build and `npm audit --audit-level=high --omit=dev` pass. Each tool was also used by hand with real photos at desktop and 375 px widths, with no console errors from the tools.

## P3 PDF Tools: Viewer, Annotator, Scan to PDF, PDF to PowerPoint, Repair (part of #94)

Five new PDF tools and three upgrades, all in the browser:

- **PDF Viewer** (its own page): pages render lazily as they scroll near (canvases far from view are freed, and pixel counts are capped lower on phones), with a thumbnail sidebar on wide screens and a "Pages" strip on phones. Zoom in and out or fit the width. Text search highlights every match, steps through them with Enter, Shift+Enter or the arrow buttons, and shows the matching line; ⌘F or Ctrl+F focuses the search box (the hint is hidden on touch screens). A PDF with no text gets a pointer to OCR PDF. "Open in…" hands the open file to the PDF Editor, Annotate, Sign, Compress, PDF to Images, Word or PowerPoint, OCR or Protect without choosing it again. Pages are drawn to canvas only, with no link or script layer.
- **Annotate PDF** (its own page): highlight by dragging, draw with mouse, pen or finger (three widths, four colours), or place a comment. Every mark can carry a comment, can be moved with the arrow keys (resized with Alt), deleted or undone, and "Add highlight / line / comment" buttons work without a pointer. Marks are saved as real `/Highlight`, `/Ink` and `/Text` annotations with appearance streams, so Acrobat, Preview and pdf.js show and can edit them, and rotated pages map correctly. Comment text goes in as PDF text strings (never markup), is capped at 5,000 characters with control characters removed, and strokes are thinned to at most 4,000 points.
- **Scan to PDF** (its own page): phones get "Take a photo" (the back camera through the file picker); desktops can use the webcam. Each photo opens a corner editor with four handles (drag or arrow keys); the page is straightened with a perspective transform (homography and bilinear sampling), can be turned, reordered or removed, and is saved in colour, greyscale or black and white (an adaptive threshold for crisp text) on A4, Letter or the photo's own size. HEIC photos are converted first, EXIF orientation is applied, and output is capped at about 300 dpi on A4.
- **PDF to PowerPoint:** each page becomes a picture on its own slide (110, 160 or 220 dpi), on page-sized, 16:9 or 4:3 slides, for all pages or a range. Up to 300 pages. The file's author, company and subject are left empty.
- **Repair PDF:** qpdf WASM rewrites the file and rebuilds the cross-reference table; if qpdf fails or its output still won't open, pdf-lib copies whatever pages it can read into a new PDF. A file that doesn't start with `%PDF-` in its first kilobyte, an encrypted PDF and a PDF with no readable pages each get a plain message.
- **PDF to Images:** WebP output (with a clear message on browsers that can't make WebP), all pages or a range, and up to 20 PDFs at once. One selected page downloads as a single picture, several as one ZIP per PDF.
- **PDF Editor:** accepts HEIC photos (heic2any) and TIFF, including every page of a multi-page TIFF. TIFF is decoded by utif2 in a Web Worker with a 60-second limit, one page at a time.

**Size guards:** HEIC dimensions are read from the `ispe` box and TIFF dimensions from each directory before anything is decoded, and pictures over 64 megapixels or TIFFs over 200 pages are refused. Rendered PDF pages are capped at 40 megapixels. Scan photos are scaled to a working size (2,400 px on low-memory phones, 3,200 px elsewhere) as they are loaded.

**Phones and tablets:** every page uses the shared device helpers, so touch screens see "Tap" wording and no keyboard hints. The viewer's toolbar wraps and the search box takes a full row on phones. Drawing, corner handles and highlights use pointer events, so they work with a finger.

**Reviews:** the security review checked untrusted PDFs, TIFF and HEIC files, comment text, file names and memory. It found that UTIF trusts the offsets in a TIFF and can loop on a crafted file, so decoding moved to a worker with a time limit and the dimension checks above; and that pptxgenjs pulled in a vulnerable `image-size`, now pinned to 2.x. The code review found a camera stream left running if the page was closed during the permission prompt, a new comment box that lost focus to the click that created it, the viewer's search box squeezed on phones, an empty PDF crashing Repair, and the first visit to PDF to PowerPoint reloading the page in development. All are fixed.

**Dependencies:** pptxgenjs 4.0.1 (MIT). TIFF pages are decoded by `utif2`, already used by the Image Converter.

Verification: 29 Vitest tests for repair, annotations (read back with pdf.js, including rotated pages), the perspective warp and filters, PPTX output, search, HEIC and TIFF limits and the registry. 15 Playwright tests for these tools on desktop and 12 on an emulated Pixel 7, each checking the downloaded file (annotations read back with pdf.js, slide count and size inside the PPTX, page sizes of the scanned PDF, WebP and ZIP contents). 731 Vitest tests in 56 files pass. The full Playwright suite (520 tests after rebasing on the P3 image tools, including the keyboard pass and axe scans), lint, type-check, build and `npm audit --audit-level=high --omit=dev` pass. Each tool was also used in a real browser at 1280 px and 375 px with no console errors.

## P3 Media, Data and Utility Tools (part of #94)

Eight new tools and five upgrades, all in the browser:

- **Video Converter:** saves MOV and MKV as well as MP4 and WebM, opens GIF, and takes up to 10 files at once.
- **Audio Converter:** reads and writes Opus (`.opus`, Ogg Opus) and audio-only WebM.
- **ODS:** Excel to CSV, Excel to JSON, Excel to PDF and the CSV & Excel Viewer open OpenDocument spreadsheets (SheetJS).
- **Extract ZIP, TAR & GZ** (was Extract ZIP): also opens `.tar`, `.tar.gz`/`.tgz` and `.gz`. gzip uses fflate with a 1 GB limit on the unpacked size; the tar reader is our own.
- **Merge Videos:** when the clips match, the packets are copied without re-encoding (Mediabunny); otherwise ffmpeg.wasm re-encodes them, padding to the first clip's size and adding silence where a clip has no sound.
- **Add Subtitles to Video:** an SRT or VTT file goes into an MP4 as `mov_text` or into an MKV as SRT; the video is stream-copied (ffmpeg.wasm).
- **SRT ⇄ VTT Subtitles:** reads either format and writes the one you pick; timing can be shifted. Listed under Text and found in Video & Audio too.
- **Text Redactor:** emails, phone numbers, card numbers (checked with the Luhn test), links, IP addresses and custom words, hidden as blocks, labels or partly shown.
- **Extract Emails, Links & Numbers:** a de-duplicated list, with the sum and average for numbers.
- **Batch Rename Files:** a pattern with `{name}`, `{n}`, `{date}`, `{modified}` and `{ext}`, find and replace, and case options; saved as a ZIP.
- **Barcode Generator:** Code 128, EAN-13, EAN-8, UPC-A, Code 39, ITF-14 and Codabar as PNG or SVG (JsBarcode).
- **Colour Picker & Converter:** HEX, RGB, HSL, HSV, CMYK and OKLCH, a WCAG contrast check and the system colour picker.

Internally there is a new option type `color` and an instant input mode `options`.

**Dependencies:** `jsbarcode` 3.12.3 (MIT), in `docs/THIRD_PARTY.md`.

Verification: 24 new Vitest tests (`tests/p3MediaDataUtils.test.ts`). 12 new Playwright tests in `e2e/p3-media-data-utils.spec.ts`, run on desktop Chrome and an emulated Pixel 7 (24 runs). 757 Vitest tests in 57 files pass. The registry now holds 123 tools.

## Platform, Security and SEO before 1.0 (#118, #122, #124)

**Security headers (#118):** `vercel.json` now sends a Content Security Policy, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options` and `Cross-Origin-Opener-Policy` with every response. `connect-src` allows only the site and the API, so no script can send a file anywhere else. The dev and preview servers read the same file, so every Playwright test runs under the policy. The first full run under it failed 7 tests: the HEIC decoder and the background remover build functions with `new Function`, so `script-src` allows `'unsafe-eval'` (explained in `docs/SECURITY.md`). After that the full suite passed.

**Audit (#118):** live CORS (only `convert-it.site` and `www.convert-it.site` allowed), rate limits, the access code, upload and input limits, error messages, and a scan of the whole git history for keys. Nothing needed fixing. Written up with the hosting plan in `docs/SECURITY.md`. Also: Dependabot waits 5 days after a release (14 for majors), CI uses 4 browser-test machines, HEIC files get the size check before decoding, and the drop zone says "Drop another PDF" instead of "Drop more a PDF".

**Open with → ConvertIt (#122):** the manifest lists `file_handlers` for PDF, images, Office files, text and data, audio and video. Installed on a computer, ConvertIt appears under Open with; the browser opens `/share?opened=1` and passes the files through the Launch Queue to the same tool picker as Share → ConvertIt. A `.txt` now opens Text to PDF and a `.webm` the Video Converter. The home page shows a small install tip where the browser offers install (Android and desktop Chrome/Edge, never iPhone/iPad); closing it is remembered. A help page, `/help/open-files`, gives the steps for Android, computers and iPhone/iPad, this device first, and is linked from the footer. Whether Android lists ConvertIt in WhatsApp's Open with menu needs a real phone; Share → ConvertIt works there either way. The Install button's accessible name now matches its visible text (axe).

**Site address and first paint (#124):** canonical links, Open Graph, the sitemap and `robots.txt` use `https://convert-it.site`, and CI fails if a built page names `vercel.app`. A 1200×630 share image (`public/og-image.png`, drawn by `scripts/share-images.mjs`) with `summary_large_image` cards. TanStack Router now splits each page into its own chunk (the home page stays in the main bundle so it paints without a second request), and the ZIP library loads only when a ZIP is downloaded: home page JavaScript fell from 755 KB to 655 KB (199 KB gzipped).

**Screen sizes:** `e2e/screens.spec.ts` opens the home page, All tools and five tool pages on 10 screens (320×568, 375×667, 393×852, 412×892, phone landscape 852×393, iPad 768×1024, iPad Pro landscape 1366×1024, laptop 1280×800, 1080p and 4K) and checks that nothing is wider than the screen, the header and heading are visible, nothing logs an error, and a real image conversion downloads a valid JPEG. Above 2,400 px wide the text scales to 125%, and above 3,200 px to 160%, so a TV shows a readable page instead of a narrow strip.

## Gap Sweep for 1.0 (#131)

**Formats:** Video Converter and Extract Audio from Video open WMV, FLV, 3GP and MPG through ffmpeg.wasm. An MPEG-PS file can look like an MP3 to Mediabunny, so a video job with no picture track now goes to ffmpeg.wasm. Compress Image and Resize Image open HEIC, AVIF, BMP and TIFF ("Keep original format" saves HEIC as JPG and TIFF as PNG). They don't take GIFs, which would lose their animation. An AVIF that would grow when compressed comes back unchanged. SVG to PNG also saves JPG.

**Options:** Video Converter has a Resolution choice (original, 1080p, 720p, 480p) that caps the shorter side and never enlarges (Mediabunny per-track size, or an ffmpeg scale filter). Video to GIF takes a start time and length and opens MKV and M4V. A start past the end gives a clear message on both engines.

**Frame Extractor opens GIFs:** our own GIF decoder (`media/gifDecode.ts`, which handles transparency, disposal and interlacing, with a 3,000-frame and 100-megapixel cap) turns the GIF into a short near-lossless video (`media/gifToVideo.ts`) that the extractor can seek through.

**New tools (125 in all):**
- **Word to Text & HTML:** `.docx` to plain text, clean HTML or Markdown, keeping headings, bold/italic, lists, links (only `http`, `https` and `mailto`) and tables (fflate + DOMParser). HTML is escaped, and Markdown escapes `<` so text can't become live HTML.
- **Voice Recorder:** records from the microphone with pause and resume, then trims and saves as MP3, M4A, WAV or OGG. It can also open an earlier recording. The microphone is released if the page closes while the permission prompt is open.

**Continue with:** after saving, Crop, Redact, Annotate, Fill Form, Scan to PDF, PDF Editor and Sign PDF offer the next tools (edit pages, annotate, sign, compress, images, Word, PowerPoint, OCR, password) with the saved PDF already loaded. The PDF Viewer uses the same list (`tools/pdf-pages/openPdfIn.ts`).

**Format pages:** 58 pages such as `/convert/png-to-webp` and `/convert/docx-to-markdown` open the right tool with the output already chosen, each with its own title, description, static page and sitemap entry. They are listed under Popular conversions on All tools. The tool page body moved to `components/tool/ToolScreen.tsx`. Format chips now report `aria-pressed`.

**README without counts:** the README no longer states how many tools there are (per category or in all), since that goes stale with every new tool. `tests/readmeCatalogue.test.ts` fails CI if a registry tool is missing from the catalogue, if the catalogue lists a tool that no longer exists, or if a tool count creeps back in.

Verification: Vitest covers the GIF decoder, GIF window, resolution cap, MPG fallback, docx reader, format pairs and registry (795 tests in 60 files pass). 18 new Playwright tests in `e2e/gap-sweep.spec.ts` run on desktop Chrome and an emulated Pixel 7 (36 runs). They check the real downloaded files: WMV/FLV/3GP/MPG to MP4, WMV to MP3, HEIC compress, 480p on 720p WebM and WMV, GIF trim, a GIF in Frame Extractor, Word to TXT/HTML/Markdown, the Voice Recorder with a fake microphone, Crop PDF → Compress, and `/convert/png-to-webp`.

## Scan on Phones

**Top bar:** on touch-only devices (phones and tablets without a mouse, through `useFinePointer` in `lib/device.ts`), the top bar has a **Scan** button that opens Scan to PDF, so people see they can scan documents, receipts and notes. Under 360 px, Scan and All tools show only their icons, with their names kept for screen readers. Desktops keep the bar as it was. The home page is unchanged.

**Save as pictures:** Scan to PDF also saves the straightened, filtered pages as JPG pictures: one page as `scan_<date>.jpg`, several as a ZIP of `scan_<date>_01.jpg`, `_02.jpg`… (`scanImageNames` in `engines/pdf/scan.ts`).

Verification: a unit test for the picture names, and a Playwright test on desktop Chrome and Pixel 7. It checks that the Scan button shows on the phone only and opens the scanner, and that two pages save as a ZIP of two JPEGs and one page as a single JPEG. pdf-p3-tools, screens (10 sizes), accessibility, keyboard and open-with pass on both projects.

## README Refresh, Demo Clips, Posters and Promo Videos (#117)

**README:** rewritten around the product. The top is the title and tagline, the 16:9 poster (laptop and phone), the tech badges, the section links and a link to the site. Then "Why ConvertIt" (five short points), "See it in action" with the hero clip (two PDFs merged, reordered and saved) and the "At a glance" grid (a clip per category, the command palette and the phone layout), "Highlights" (PDF Editor and signing, Image Editor and passport photos, image extender, Scan to PDF, video and audio, Chat with PDF, the command palette), the full tool list collapsed per category, a short privacy section and a few commands for developers. The poster and the hero clip are kept apart by the "Why ConvertIt" points, so the top isn't two big images in a row.

**Developer material moved out of the README** (owner's call: the README is about features): `docs/ARCHITECTURE.md` (overview and diagram, tech stack, how Chat with PDF works, adding a tool), `docs/DEVELOPMENT.md` (setup, Docker, LibreOffice, tests, YouTube operations, the demo clips and posters) and `docs/TROUBLESHOOTING.md` (Chat with PDF errors, YouTube, old `.doc`/`.ppt`). Nothing was dropped except the stale v0.4.0 test counts.

**`npm run promo`** (`apps/web/scripts/promo.mjs`) drives the real app with Playwright against a dev server or a preview. It records 11 flows (hero, sign, images, media, documents, data, text, files, utilities, palette, phone) with a drawn pointer and click ripples, then uses ffmpeg to write each one as an MP4 (`docs/media/clips/`, 30 fps, H.264) and a GIF for the README (`docs/media/`, 10 fps, a few hundred KB). It also draws two posters from live screenshots: `poster-16x9.png` (1920 × 1080) and `poster-9x16.png` (1080 × 1920). Both show the app on a laptop and a phone, so people see it works on either. The posters, the promo end card and the share image state no tool count (owner's call: counts go stale). They say what the app does instead: "Every file tool you need. Right in your browser.", nothing uploaded, free. Finally it builds two promo videos: `promo-16x9.mp4` (about 30 s: title card, merge PDFs, extend a photo, the command palette, end card) and `promo-9x16.mp4` (about 17 s: the phone clip in a story frame). `--only <names>` re-records some clips, and `posters` redraws the posters. The posters reuse the templates from `scripts/share-images.mjs`, which draws the link preview.

The demo files are made up: a drawn scribble for the signature, a drawn sunset for the image clip, the e2e fixtures for documents, and example.com addresses and a test card number in the redactor clip.

## Release 1.0.0

Version 1.0.0 in `package.json`, `apps/web/package.json`, `package-lock.json` and `apps/api/pyproject.toml` (the API's `/api/health` reports it; `tests/test_health.py` checks it). ROADMAP gets a v1.0.0 section; the release notes are on the GitHub release `v1.0.0`. They name no tool count, like the README and the posters.

At release: 800 Vitest tests in 61 files and 653 Playwright tests in 29 files (desktop, Pixel 7 and installed-app runs), plus the pytest suite, all run in CI. Next: UI translations (#95).

## Word to PowerPoint

**The tool:** open a `.docx` and get a deck: a title slide (from the Title and Subtitle styles, or the first heading, or the file name), an optional agenda, and a slide per section with its key points. Pictures and tables stay with their section, and the section's full text goes into the speaker notes. Everything runs in the browser; nothing is uploaded and no AI model is used.

**The package, `packages/doc-to-slides`:** a new npm workspace (`packages/*`), written to be published on its own later. mammoth reads the `.docx` as HTML (Title and Subtitle styles mapped to the cover), which is flattened into headings, paragraphs, list items, pictures (only pictures inside the file; links are never fetched) and tables (up to 8 × 6). Slides follow the top heading level in use; a single top heading at the start becomes the deck title. A section of more than 12 sentences is split at its sub-headings; any part still longer than 18 sentences is split at paragraph breaks into at most 6 "continued" slides of similar size. A document without headings becomes a slide every few sentences (at most 20 slides), titled with a short sentence that states its point, or the opening sentence cut where a phrase starts ("Planting trees is cheaper"). Ranking compares every pair of sentences, so it stops at 400 per slide: a 5,000-sentence document takes about half a second.

**Tuned on real documents:** seven open-licence Word files from Figshare (theses, a preprint, supplementary methods, a questionnaire, policy-paper appendices), not committed. What they changed:
- Bold lines typed as headings (no heading styles) become headings, and a bold first and second line the title and subtitle. A bold sentence or a lead-in ending in ":" doesn't.
- Tables of contents, lists of figures and tables, reference lists and dot-leader lines are left out (by Word style and by heading name), and so is a short author/date line under the title.
- Numbers like "1.2" and "IV." are dropped from slide titles.
- Past 40 slides, sections are no longer split at their sub-headings: a thesis went from 136 slides to 49.
- Text above the first heading is called "Overview" when the document has its own Introduction.
- Only pictures in formats both browsers and PowerPoint show are kept (Word's EMF/WMF drawings are skipped).

**Library and command line:** `docxToPptx(bytes, { theme })` returns a finished `.pptx`, and `npx doc-to-slides report.docx` writes one (`--outline` prints the JSON). The `.pptx` writer moved from the app into the package and reads picture sizes from the file's own header, so it works in Node; linkedom supplies `DOMParser` there. The package builds to `dist/` with type definitions (20 KB packed); the app uses its source through a `source` export condition.

Key points are picked by TextRank: sentences are scored by how much they share with the rest of the section (TF-IDF cosine, IDF over the whole document, numbers counted as words), with a boost for opening sentences and list items. A pick that repeats one already taken (similar overall, or most of its words in the other) is passed over, and a sentence repeated word for word is used once. Bullets are tidied: "However," and filler like "It is important to note that" go, "in order to" becomes "to", bracketed examples are removed, and long sentences are cut at a clause break. Every other sentence is kept, best first, as a suggestion.

**The editor:** a slide list, a live 16:9 preview drawn in the same inches as the `.pptx`, and the selected slide's title, bullets (edit, move, remove back into the suggestions, add), suggestions (one click to add), pictures and tables to show, and notes. Slides can be added, deleted, moved with buttons or dragged; undo and redo (buttons, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z) group typing in one field into one step. Light, Dark and Warm themes; 3–6 key points per slide with "Pick again", which can be undone. The `.pptx` is written with pptxgenjs (16:9, Arial, text shrinks on busy slides) and loads only when downloading.

**Fixtures:** `apps/web/scripts/make-slides-fixtures.mjs` writes `e2e/fixtures/policy.docx` (Title and Subtitle, headings with sub-headings, a list, a table and a picture) and `essay.docx` (no headings).

Verification: 18 Vitest tests (`tests/wordToPowerpoint.test.ts`: sentence splitting, bullet tidying, generated titles, sections, long-section splits, repeats, generated titles, pictures and tables, both real Word files, the deck helpers and undo history) and 5 Playwright tests (`e2e/word-to-powerpoint.spec.ts`, on desktop Chrome and Pixel 7: edit, undo, theme and download with every request off the machine blocked, then the `.pptx` is unzipped and its slides, agenda, notes, picture and theme checked; a file without headings; a file that isn't a Word document; an axe check of the loaded editor in both themes). The keyboard and accessibility suites cover the empty page like every group tool. The package has 18 tests of its own (`packages/doc-to-slides/test`, plain Node with no browser globals): the real-document cases above, picture sizes, `docxToPptx` unzipped and checked, and the command-line tool built and run as it ships. CI runs them in the first job.

**Published:** the package moved to its own repository, https://github.com/Joel-Joseph-George/doc-to-slides (CI on Node 20, 22 and 24), and `doc-to-slides@0.1.0` is on npm. ConvertIt now installs it from npm: `packages/` and the `source` export condition are gone, and so is the package step in CI, since its tests run in its own repository.

---

## YouTube: embedded-player retry and direct links

**Why:** YouTube refuses Render's datacenter IP with a bot check (#1). Savefrom's links turned out to come from YouTube's embedded player, so this tries the same player from Render before paying for a proxy.

**What changed:**
- When a lookup, download or caption request is blocked, the API retries once with yt-dlp's `web_embedded` client. If that fails too, the original "blocked" error is shown. A working retry logs `youtube_fallback_used`.
- `/api/youtube/info` returns `directDownload`, a file of up to about 360p that the browser saves straight from Google. The page shows it as a link under the Download button, only for `https` addresses on `googlevideo.com`.
- The embedded player has no separate audio stream, so audio-only jobs take a small video instead of the 1080p one, and the file-size limit now also stops segmented streams part-way.

**Still open:** whether Render's IP gets through can only be seen after a deploy. If it doesn't, the next step is a proxy for the lookup only.
