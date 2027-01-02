# ConvertIt: Project Status & Roadmap

> **Current Version:** `v1.0.0` (December 2026: every tool runs in the browser except the YouTube downloader and Chat with PDF)  
> **Repository:** [ConvertIt](https://github.com/Joel-Joseph-George/convert-it.git)  
> **Status:** Deployed (web on Vercel, API on Render). Tools in 8 categories, all running in the browser except two: only the YouTube downloader and Chat with PDF use the server (plus old `.doc`/`.ppt` files in Word and PowerPoint to PDF). The YouTube downloader is kept but is not the home page focus, because YouTube blocks hosted servers (#1).

---

## 1. What Has Been Completed

### After 1.0.0

- [x] **Word to PowerPoint:** a `.docx` becomes slides, one per section, with the key points picked by TextRank (no AI, nothing uploaded). An editor lets people fix the picks (other sentences offered as suggestions), reorder, undo, add a title, agenda and theme, then download a `.pptx` with speaker notes. The summarizer is its own package, `packages/doc-to-slides` (library, `.pptx` writer and command-line tool), tuned on real papers and theses.
- [x] **Publish `doc-to-slides`:** moved to its own repository (https://github.com/Joel-Joseph-George/doc-to-slides), published 0.1.0 to npm (https://www.npmjs.com/package/doc-to-slides), and the app now installs it from npm.

### v1.0.0 (December 2026)

The P2 and P3 tool batches, the platform work and the polish before 1.0. Details are in section 2 ("Planned work") and in `docs/PROGRESS.md`.

- [x] **Device-specific interface and faster CI** (#110, #111, #113): shortcuts and wording that match the device; the browser tests split across machines.
- [x] **P2 tools** (#89, #90, #91, #92, #93, #102; PRs #112, #115, #116, #123): images, PDF, data, text, utilities, video and audio, Whisper transcription on the device and YouTube subtitles.
- [x] **P3 tools and the image extender** (#94, #120; PRs #126, #127, #128): PDF viewer and annotator, Scan to PDF, PDF to PowerPoint, repair, photo filters, text on images, screenshot beautifier, image extender, merge videos, subtitles, text redactor, batch rename, barcodes and colours.
- [x] **Platform, security and SEO** (#118, #122, #124; PR #129): security headers and a Content Security Policy, Open with ConvertIt, the convert-it.site domain, a share image and a faster first paint on phones.
- [x] **Gap sweep** (#121, #131; PR #132): WMV, FLV, 3GP and MPG; video resolution; GIF trim; GIFs in Frame Extractor; Word to Text & HTML; Voice Recorder; Continue with; format pages.
- [x] **Scan on phones** (PR #133) and the **README refresh, demo clips, posters and promo videos** (#117; PR #130).
- [x] **Dependencies** (#96, #97, #98, #101, #106, #107, #108, #114): ESLint 10, jest-dom 8, yt-dlp 2026.12.12 and grouped updates.

### v0.4.0 (December 2026)

- [x] **PDF Editor** (#43, #44, #50): one page grid to merge PDFs and images, reorder, rotate, delete and split. Replaces Merge, Split, Rotate, Remove Pages, Organize and Images to PDF; their old links redirect. Sign PDF can use an uploaded signature photo, with the paper removed. Full-width responsive layout (#49).
- [x] **Sharper background removal** (#53): ORMBG replaces MODNet, and passport photos can get a new background colour.
- [x] **YouTube cookies on read-only mounts** (#40): each operation uses an in-memory copy of `YT_COOKIES_FILE`; `/api/health` reports `ytCookiesFileAvailable`.
- [x] **Home page takes any file** (#54): drop, choose or paste any file and get the matching tools.
- [x] **Office and PDF documents in the browser** (#55): Word, PowerPoint and Excel to PDF (docx-preview, pptx-renderer, ExcelJS) and PDF to Word / PDF to Excel (pdfjs + docx / SheetJS) no longer upload the file. Old binary `.doc` and `.ppt` files still go to the server's LibreOffice, with a notice in the UI.
- [x] **Server PDF converters removed** (#56): the API no longer ships `pdf2docx` (and the AGPL PyMuPDF it pulled in), `pdfplumber` or `openpyxl`. The backend now serves Chat with PDF, the YouTube downloader and the legacy `.doc`/`.ppt` fallback.
- [x] **Static page per tool** (#59, #73): each tool gets its own HTML page with title, description and Open Graph tags, plus `sitemap.xml` and `robots.txt`.
- [x] **Instant-tool template** (#61, #72): one shared page for type-or-paste tools, first used by Word & Character Counter and Case Converter.
- [x] **Office fonts and better PDF to Word / Excel** (#69, #74): Carlito and Caladea for Calibri and Cambria; PDF to Word keeps colours, pictures, ruled tables and two-column order; better stream tables in PDF to Excel.
- [x] **Mediabunny media engine** (#63, #75): WebCodecs conversion with ffmpeg.wasm only as a fallback.
- [x] **Command palette, favourites, 8 categories and badges** (#57, #58, #60, #62, #34, #76): ⌘K palette, ★ favourites, "Runs in your browser" / "Uses our server" badges, tools listed in more than one category, and a `?` shortcuts dialog.
- [x] **Repo hygiene** (#70, #31, #33, #32, #30, #77): MIT license, Dependabot and blocking audits, PWA update prompt and offline banner, axe checks in e2e, streaming ZIP downloads.
- [x] **25 new browser tools** (#64, #65, #66, #67, #68, #85): PDF watermark, page numbers, flatten, metadata, extract images, Markdown to PDF; image metadata viewer, redact, watermark, favicon, ICO, signature extractor; JSON formatter, YAML ⇄ JSON, text diff, text cleaner, CSV & Excel viewer; create/extract ZIP, file hash, QR code, Base64; Trim Video, Compress Video, Trim Audio. A keyboard test covers every tool page.
- [x] **Logo watermarks** (#87): Watermark image and Add Watermark (PDF) take a logo or image as well as text. This closed #65 and #66.
- [x] **EPUB tools** (#35): EPUB Converter (EPUB to Markdown, HTML or PDF; DRM-protected books get a clear error; Markdown with pictures comes as a ZIP with an images folder) and Markdown to EPUB (EPUB 3, one chapter per top-level heading). Both in the browser.
- [x] **Dependency updates** (#78, #81, #86): Vitest 5, openai 3 (on `httpx2`), jsdom 31, GitHub Actions updates; Dependabot skips Tailwind 4 and react-hooks 7 majors for now.

### v0.3.0 (November 2026)

- [x] **New PDF tools** (#17, #36): Organize pages, Compress, OCR to searchable PDF or text (English), Sign, Protect and Unlock (AES-256 via qpdf WASM). All in the browser.
- [x] **New image tools** (#18, #36): Remove background (portraits, MODNet), Remove photo metadata, social-media size presets in the editor, target-size mode in Compress image.
- [x] **Presets, chained conversions and replay history** (#24): save tool options as presets, chain one tool's output into the next, and re-run past conversions from local history.
- [x] **Installable PWA** (#16, #26, #37): manifest, icons, offline app shell, a service worker that caches hashed and versioned assets, Web Share Target, and an "Install app" button.
- [x] **Access code UI** (#13), **long-lived `/vendor` caching on Vercel** (#12), **SheetJS upgrade** (#14) and **repo cleanup** (#15).
- [x] **Bug fixes** (#25): ffmpeg.wasm progress, cancel and duplicate instances (#7); queue removal, retry and ZIP name collisions (#8); failed-upload error (#9); client IP behind a proxy (#10, code side); tool-page error buttons and server health re-checks (#11).
- [x] **Pre-release fixes** (#41): Vercel install failure (OCR data package not declared), access-code guessing through unthrottled job-status requests, and service-worker cache writes that could fail loads or store HTML as an asset.
- [x] **Vercel Web Analytics** (#38): cookieless page-view counts on the hosted site.

### v0.2.0 (November 2026)

- [x] **Image Editor & home page revamp** (#21): the home page now leads with a photo drop target. The editor crops (free and 1:1, 4:5, 3:2, 16:9, 9:16), makes passport photos for six countries with a face guide and 6×4 in print sheet, rotates, flips, resizes, and exports JPG/PNG/WebP to a target KB size. Fully in the browser. Covers most of #18.
- [x] **YouTube downloader moved to `/tools/youtube`** and listed in All tools, so work on it can continue without blocking the home page.
- [x] **Chat with PDF** (#2, #3): on-device search with a MiniLM embedding worker and IndexedDB cache, Gemini answers with clickable page citations.
- [x] **Tool testing round & fixes** (#22): automated checks of every tool with generated files, checking actual output contents. Fixed: compression levels ignored and compressed files growing, SVG to PNG failing, AVIF output mislabelled, PDF to images never finishing (#5), split range and image fit ignored, WebP in Images to PDF (#6), CSV/Excel to JSON options ignored, PDF to Excel CSV/mode ignored, LibreOffice outputs named `input.pdf`, GIFs upscaled, ffmpeg.wasm hanging on the dev server, empty conversions spinning forever.
- [x] **Chat reliability:** Gemini errors are logged with the provider's message and mapped to specific messages (bad key, missing model, region, rejected request). A broken cached embedding model is detected, cleared and re-downloaded automatically, and **Clear stored data** now also clears it.

### v0.1.0 (initial release)

### 🎨 Design & User Experience
- [x] **Dual Theme System:** Full Obsidian Utility (Dark) and Utilitarian Precision (Light) themes matching Figma/Stitch specs with instant, non-flickering theme toggling.
- [x] **Zero Third-Party Assets:** 100% self-hosted typography via `@fontsource/inter` and `@fontsource/jetbrains-mono`. Zero external runtime CDN or Google Fonts requests.
- [x] **21 Design Views & Components:** Built pixel-perfect DropZone, CategoryChips, FormatPills, Dynamic OptionsPanel, FileQueue, FileRow, DataPreviewTable, EngineBadge, PrivacyLine, and StatusPill.
- [x] **Keyboard & Navigation:** Global `⌘K` / `Ctrl+K` quick-search trigger, 2px focus-visible rings on all interactive elements, and accessible tab flows.
- [x] **Accessibility Hardening:** `@media (prefers-reduced-motion: reduce)` support, explicit ARIA roles (`role="progressbar"`, `role="alert"`), and screen reader descriptors.

### ⚡ Client-Side Browser Engines
- [x] **Code-Split Engine Architecture:** Dynamic asynchronous loading reducing the initial web bundle by **75%** (down to 463 kB).
- [x] **Data Engine (SheetJS):** Bidirectional conversions between CSV, JSON, and XLSX with live table previewing.
- [x] **PDF Tools (pdf-lib & pdfjs-dist):** Merge PDF, extract PDF pages, render PDF to PNG/JPEG, images to PDF, with canvas-based preview rendering.
- [x] **Audio & Video (Mediabunny, #63):** WebCodecs conversion through Mediabunny (~200 KB gzip) with encoder add-ons for MP3, FLAC and Firefox AAC, and gifenc for GIFs. ffmpeg.wasm (single-threaded, self-hosted) is downloaded only for inputs or formats the browser can't handle, such as AVI, WMA and AIFF.
- [x] **Image Tools:** Canvas-based JPEG, PNG, WebP converters with quality sliders, and `heic2any` decoder for Apple HEIC photos.
- [x] **Text Tools:** Markdown to HTML (`marked`) and HTML to Markdown (`turndown`).
- [x] **Batch Archiving:** In-browser client ZIP generation via `fflate` for multi-file downloads.

### 🎥 YouTube Downloader Module
- [x] **Strict SSRF / Host Allowlist:** Validates URLs, upgrades to HTTPS, strips userinfo, rejects non-YouTube domains and playlist/channel injections.
- [x] **Metadata & Stream Extraction:** Asynchronous extraction of video details, duration caps, view counts, and available resolution profiles up to 1080p.
- [x] **Staged Transcoding & Audio Extraction:** Downloads via `yt-dlp` (0–85%), transcodes via FFmpeg to MP3, M4A, OPUS, or WAV (85–100%), with optional thumbnail embedding and metadata tagging.
- [x] **Time Trimming:** Precise start/end time trimming (`trimStart`, `trimEnd`) during download.
- [x] **Sanitized Error Mapping:** Transparent user-facing error cards (e.g. `UPSTREAM_BLOCKED`, `AGE_RESTRICTED`, `VIDEO_TOO_LONG`, `LIVE_NOT_SUPPORTED`).
- [x] **Feature Gating:** Clean, complete removal of YouTube UI and API routes when `ENABLE_YOUTUBE=false`.

### 🖥️ Ephemeral Backend & Server Tools
- [x] **FastAPI Core:** Python 3.12 service with structured JSON logging (`structlog`), unified error envelope, and request ID tracking.
- [x] **Admission Control & Rate Limiting:** Per-IP sliding-window rate limiter, active job limits, and PSUTIL memory guard for heavy conversions.
- [x] **Multi-Backend Queueing:** Support for in-memory asyncio worker pools (default) and Redis queues (`fakeredis` supported).
- [x] **Ephemeral Disk Cleaner:** Automated disk wiper on startup; completed files deleted 60 seconds after first download or at 15-minute TTL.
- [x] **Server Document Tools** (v0.1.0):
  - `pdf2docx`: PDF to Word `.docx` with layout reconstruction. *(Removed in #56; now in the browser.)*
  - `pdfplumber` + `openpyxl`: Multi-sheet PDF to Excel table extractor with scanned-PDF detection returning `NO_TABLES_FOUND`. *(Removed in #56; now in the browser.)*
  - LibreOffice Headless: Isolated user installation profiles (`-env:UserInstallation`) to prevent concurrency locks, with SIGTERM process group termination on timeout.
- [x] **Multi-Stage Dockerfile:** Non-root user (`appuser:10001`), lightweight base, with `ARG INSTALL_LIBREOFFICE=true|false`.

### 🧪 Verification & Testing
- [x] **Frontend Unit & Component Tests:** 800 Vitest tests in 61 files at v1.0.0 (381 at v0.4.0, 138 at v0.3.0, 93 at v0.2.0, 69 at v0.1.0).
- [x] **E2E Browser Tests:** 653 Playwright tests in 29 files at v1.0.0, counting the desktop, Pixel 7 and installed-app runs (220 at v0.4.0, 22 at v0.3.0, 7 at v0.2.0): core flows, Chat with PDF, workflows, every tool group, Office and media in the browser with off-device requests blocked, the PWA, axe scans and a keyboard pass over every tool page.
- [x] **Backend Integration Tests:** 109 pytest tests at v0.4.0 (111 at v0.3.0, 105 at v0.2.0, 44 at v0.1.0), including job lifecycle, access-code and rate-limit checks. The count fell when the server PDF engines were removed (#56).
- [x] **Security Audits:** 0 known vulnerabilities via `pip-audit`.

---

## 2. Immediate Next Steps

### Planned work
The plan in `docs/research/browser-first-rnd.md` (section 8) is done: P1 shipped in v0.4.0, and P2, P3 and the platform work in v1.0.0. Next after 1.0: UI translations (#95). Done for 1.0:
- **P2 and P3 tools** from the R&D (section 4 of `docs/research/browser-first-rnd.md`), to be filed as a few bundled issues by category.
  - [x] **P2 images (#90)** and **Resize Image in pixels (#102)**: Remove White Background, Stitch Images, Split Image, Border & Rounded Corners, GIF Maker, Compare Images, Colour Palette, Image to Base64; Resize Image gets a Percentage/Pixels mode with an aspect-ratio lock. The SVG Optimizer and Social Media Image Resizer from #93 came in the same PR; the rest of #93 is separate.
  - [x] **P2 PDF (#89)**: PDF Editor gains Duplicate, Reverse and Keep odd/even; Header & Footer (shares its layout with Add Page Numbers); Fill PDF Form; Text to PDF and HTML to PDF; Crop PDF (drawn or detected margins); Resize PDF Pages and margins; Merge Front & Back Scans; N-up PDF; secure Redact PDF (redacted pages rebuilt as images); Compare PDFs (pixel overlay and text diff); Change PDF Password and permissions (qpdf WASM). All in the browser.
  - [x] **P2 data, text and utilities (#91, #93)**: XML ⇄ JSON, CSV Cleaner (with delimiter conversion; pipe added to the CSV and Excel tools), Merge or Split Spreadsheets, JSON Diff, Find & Replace (regular expressions in a worker with a 2-second limit), Markdown Editor with .md, HTML and PDF export; Encrypt & Decrypt Files (AES-256-GCM, PBKDF2), File Type Detector (also used by the home-page drop), QR Code Scanner (camera or picture), Password Generator, URL Encode & Decode, JWT Decoder and Timestamp Converter. All in the browser.
  - [x] **P3 images (#94) and the image extender (#120)**: Photo Filters, Add Text to Image, Screenshot Beautifier and Image Extender (Story 9:16, post 4:5, square or a custom ratio, filled with a blurred copy, mirrored edges, edge colours or one colour), each with a live preview. The Image Converter saves AVIF, GIF and BMP and opens GIF, BMP, TIFF and HEIC. The size check before decoding now reads TIFF, HEIC and AVIF headers (#118). An AI fill was tried (MI-GAN and LaMa in the browser) and left out: it smeared or invented content, see #120.

  - [x] **P3 PDF (part of #94)**: PDF Viewer (thumbnails, zoom, search, open in any PDF tool), Annotate PDF (highlights, drawing and comments as real PDF annotations), Scan to PDF (camera or photos, 4-corner perspective crop, black-and-white filter), PDF to PowerPoint (pptxgenjs), Repair PDF (qpdf WASM, pdf-lib fallback); PDF to Images gains WebP, page ranges and several PDFs at once; the PDF Editor accepts HEIC and multi-page TIFF. All in the browser.
  - [x] **P3 media, data and utilities (part of #94)**: Video Converter saves MOV and MKV, opens GIF and takes up to 10 files; Audio Converter reads and writes Opus and audio-only WebM; Merge Videos (lossless when clips match, otherwise re-encoded), Add Subtitles to Video (MP4 or MKV), SRT ⇄ VTT Subtitles, Text Redactor, Extract Emails, Links & Numbers, Batch Rename Files, Barcode Generator and Colour Picker & Converter; the Excel tools and the CSV & Excel Viewer open ODS; Extract ZIP also opens TAR, TAR.GZ and GZ. All in the browser.
- **UI translations (i18n):** the interface in major languages such as Japanese, Chinese, French, German, Spanish and Hindi.
  - [x] **P2 media (#92), transcription and subtitles (#19), client IP behind Render (#10)**: Crop & Rotate Video (drawn crop, 16:9, 9:16, 1:1 and 4:5), Remove Audio from Video (copied, no re-encode), Change Speed (0.25×–4×, pitch kept), Volume & Normalise (gain in dB or EBU R128 loudness), Merge Audio (with crossfade), Frame Extractor (one frame, every N seconds or a contact sheet), Screen Recorder (desktop browsers), Transcribe Audio & Video (Whisper tiny in the browser; TXT, SRT, VTT) and YouTube subtitles, auto-captions and chapters (server). The rate limiter now finds the client IP correctly on Render without any setting. A Gemini summary of transcripts is left out: it would send the transcript to a server, and Transcribe promises everything stays on the device.
- [x] **Platform, security and SEO before 1.0 (#118, #122, #124)**: security headers and a Content Security Policy on every page (tested under the whole browser suite), a security audit and hosting plan (`docs/SECURITY.md`), Dependabot cooldown, a 4th browser-test machine, a HEIC size check before decoding and "Drop another PDF" wording. Open with → ConvertIt on computers (manifest `file_handlers` and the Launch Queue), an install tip on Android and desktop (never iPhone/iPad) and a help page "Open files from other apps". The site address is `https://convert-it.site`, with a 1200×630 share image. Each page's code loads when opened (home page JavaScript 755 KB → 655 KB). A final test runs the app on 10 screens, from a 320 px phone to a 4K TV, where text now scales up.
- [x] **Gap sweep for 1.0 (#131)**: Video Converter and Extract Audio open WMV, FLV, 3GP and MPG, and the Video Converter can cap the size at 1080p, 720p or 480p; Video to GIF takes a start time and length; Frame Extractor opens GIFs; Compress and Resize Image open HEIC, AVIF, BMP and TIFF; SVG to PNG also saves JPG. New tools: Word to Text & HTML (TXT, HTML or Markdown) and Voice Recorder. PDF tools offer "Continue with" (compress, sign, OCR…) after saving. 58 format pages such as `/convert/png-to-webp` open the right tool with the format already chosen, listed under Popular conversions on All tools.
- [x] **Scan on phones**: phones and tablets get a Scan button in the top bar (desktops keep the clean bar). Scan to PDF also saves the straightened pages as JPG pictures.
- [x] **README refresh and demo clips (#117)**: a hero clip and an "At a glance" grid with one clip per category, the phone layout and the command palette; the full tool list collapsed by category. `npm run promo` re-records every clip from the real app (GIF for the README, MP4 for the web and the portfolio) and draws two posters (16:9 and 9:16) and two short promo videos. The README is now about the features (why, clips, highlights, the tool list); architecture, development and troubleshooting moved to `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md` and `docs/TROUBLESHOOTING.md`.
- **Hosting move:** not needed for now; if Vercel bandwidth passes about 50 GB a month, `/vendor` moves to Cloudflare R2 (see `docs/SECURITY.md`).
- **Accessibility:** a VoiceOver pass on macOS and iOS is still manual (the automated part of #32 is done).

### Open bugs and chores (GitHub issues)
- [x] **#1** YouTube downloads blocked on Render (bot check). Closed as a hosting limit: cookie and proxy support are in (#40); see `apps/api/README.md`. A free retry as YouTube's embedded player is in, still to be proven from Render's IP.
- [x] **#7** ffmpeg.wasm: progress goes to the wrong file, cancel doesn't stop, duplicate instances.
- [x] **#8** Queue: removed items still convert, retry double-converts, ZIP name collisions.
- [x] **#9** API: failed upload raises `UnboundLocalError` instead of a clean error.
- [x] **#10** Rate limits treated every user as one IP behind Render's proxy. The proxy count defaults to 2 on Render (Cloudflare, then Render's proxy), spoofed `X-Forwarded-For` entries are ignored, and job polling and progress streams don't count against the per-minute limit. Still to check once on the deployed API (see the checklist below).
- [x] **#11** Error buttons do nothing on tool pages; server health never re-checks.
- [x] **#13** Access code can't be entered in the UI. **#12** Cache `/vendor` assets on Vercel. **#14** Replace `xlsx@0.18.5`. **#15** Repo hygiene.

### Manual test checklist (not covered by the automated round)
- [ ] HEIC to JPG with a real iPhone photo.
- [ ] PowerPoint to PDF with a real `.pptx`.
- [ ] YouTube downloader on the deployed API.
- [ ] Rate-limit IP on Render: with `TRUSTED_PROXY_HOPS` unset (automatic: 2 on Render), confirm two different networks get separate buckets (the `job_enqueued` log line shows the resolved `client_ip`). If it was set by hand on Render, remove it or set it to 2.
- [ ] Chat with PDF end to end on the deployed site, after setting a valid `GEMINI_API_KEY`.
- [ ] Image editor and converters on Safari (macOS and iOS) and Android Chrome.

### Deployment & setup

- [x] **Hosting Provider Selection:** API on Render, web app on Vercel.
- [x] **Domain & CORS Configuration:** `ALLOWED_ORIGINS` and `VITE_API_BASE_URL` are set for the Vercel and Render deployments.
- [ ] **Optional Access Code Configuration:**
  - Set `ACCESS_CODE` in `.env` if lightweight passphrase protection is desired for private personal hosting.
- [ ] **Candidate Host Smoke Test:**
  - Run `python scripts/youtube_smoke_test.py` on the target server to verify that the host IP is not flagged by YouTube bot detection.
- [x] **LibreOffice Host Decision:** enabled on Render; Word and Excel to PDF were verified against the live API. Since #55 it only handles old `.doc` and `.ppt` files.
- [ ] **Hosting move:** later, undecided.

---

## 3. Polish & Enhancement Backlog (Future Releases)

### 🏎️ Performance & Architecture
- [ ] **Web Worker Offloading for FFmpeg & HEIC:**
  - *Current:* Conversions run in asynchronous tasks on the main browser thread.
  - *Enhancement:* Move heavy WebAssembly FFmpeg encoding and `heic2any` decoding into dedicated Web Workers (`apps/web/src/workers/`) so long renders never introduce minor frame drops.
- [x] **Streaming ZIP Downloads** (#30): Download all streams a stored ZIP with fflate, straight to disk where `showSaveFilePicker` is available.

### ✨ User Interface & Interactions
- [x] **Visual Page Reordering for PDF Tools** (#28): the PDF Editor (#44) merges PDFs and images on one drag-and-drop page grid.
- [ ] **Audio Waveform Preview:**
  - Add a lightweight visual audio waveform scrubber for YouTube audio trimming (`trimStart` / `trimEnd`) before starting the download. (Trim Audio already has a waveform for local files, #64.)
- [x] **Keyboard Shortcut Modal** (#34): `?` opens a shortcuts dialog, also linked from the footer.

### 📄 Document & OCR Enhancements
- [x] **Chat with PDF.** Search selectable text on-device and stream answers from Gemini with clickable page citations. The browser caches document indexes by file hash. The API admits each stream as a light job.
- [x] **More image tools (#18):** Remove background (portraits, MODNet in the browser; ORMBG since #53), Remove photo metadata (lossless EXIF/GPS strip with a preview of what's found), social-media size presets in the editor, and target-size mode in Compress image.
- [x] **More PDF tools (#17):** Organize pages (drag-and-drop reorder, rotate, delete), Compress, OCR to searchable PDF or text (tesseract.js, English), Sign (drawn/typed signature, text, date), Protect and Unlock (qpdf WASM, AES-256). All in the browser.
- [x] **OCR for PDF to Excel:** when a PDF fails with `NO_TABLES_FOUND`, the message points to OCR PDF first (#69). More OCR languages could be added as optional downloads.
- [x] **EPUB & E-Book Converters** (#35): EPUB Converter (to Markdown, HTML or PDF) and Markdown to EPUB, in the browser.

### 📱 Progressive Web App (PWA)
- [x] **Service Worker Offline Mode** (v0.3.0; follow-ups in #33):
  - Register a Service Worker with CacheStorage so all browser-based conversion tools (Image, Data, PDF, Text) work 100% offline without an active internet connection.
- [x] **Web App Manifest** (v0.3.0):
  - Add `manifest.webmanifest` and installable icons so ConvertIt can be installed as a standalone desktop/mobile app.

---

## 4. Maintenance Checklist

| Task | Frequency | Command / Procedure |
|---|---|---|
| **Update yt-dlp** | Weekly (automatic) | The `Bump yt-dlp` workflow opens a PR; by hand: `./scripts/bump_ytdlp.sh && pytest` |
| **Update other dependencies** | Weekly (automatic) | Dependabot opens grouped minor/patch PRs and one PR per major bump (`.github/dependabot.yml`). Minor/patch PRs approve themselves and squash-merge once the required checks pass (`dependabot-automerge.yml`); majors get a comment and wait for a person |
| **Audit Python Dependencies** | Every CI run (blocking) | `pip-audit --skip-editable`; accept a non-applicable advisory with `--ignore-vuln <ID>` in `ci.yml`, with a comment |
| **Audit Node Dependencies** | Every CI run (blocking) | `npm audit --audit-level=high --omit=dev`; fix with `overrides` in `package.json` |
| **Run E2E Flows** | Prior to release | `cd apps/web && npm run test:e2e` |
| **Verify YouTube Smoke Test** | When host changes | `python scripts/youtube_smoke_test.py` |

**Pinned or held back (and why):**

- `overrides.exceljs.unzipper` ^0.12.5 and `overrides.exceljs.uuid` ^11.1.1: ExcelJS 4.4 is unmaintained and pins vulnerable versions. The zip-slip advisory only affects extracting to disk, which the browser never does, but the override keeps the blocking audit green.
- `jsdom` stays on `~31.2` (in `apps/web/package.json`, not an override): from 31.3, Vitest 5 can't read the bytes of a jsdom `Blob`, so the queue tests fail. A root `overrides` entry for it clashed with Dependabot's lockfiles and was removed.
- `@types/node` majors are skipped by Dependabot: they follow the Node version in `ci.yml` (22).
- TypeScript stays on 5.x until typescript-eslint supports 7 (it allows TS below 6.1).
- `eslint-plugin-react-hooks` 7 runs only `rules-of-hooks` and `exhaustive-deps`. Its React Compiler rules (`refs`, `set-state-in-effect`, `immutability`, `static-components`) flag 35 existing patterns, to be migrated in their own PR.
