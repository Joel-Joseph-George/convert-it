<div align="center">

# ConvertIt

**A minimal, ad-free web app for editing photos, chatting with PDFs and converting files between audio, video, image, PDF, document, spreadsheet and text formats. Most tools run entirely in your browser.**

<a href="https://convert-it.site"><img src="docs/media/poster-16x9.png" width="800" alt="ConvertIt on a laptop and a phone: every file tool you need, right in your browser; nothing leaves your device"></a>

[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-CSS-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Playwright](https://img.shields.io/badge/Playwright-E2E-45ba4b?logo=playwright&logoColor=white)](https://playwright.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-Unit%20Tests-729B1B?logo=vitest&logoColor=white)](https://vitest.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

[At a glance](#-at-a-glance) • [Features](#-key-features) • [Image Editor](#-image-editor) • [Chat with PDF](#-chat-with-pdf) • [Architecture](#-architecture) • [Tools Catalogue](#-supported-tools-catalogue) • [Quickstart](#-quickstart) • [Docker](#-docker-deployment) • [Roadmap](docs/ROADMAP.md)

**[Open ConvertIt → convert-it.site](https://convert-it.site)** · free · runs in your browser, nothing uploaded · no ads, no sign-up

<img src="docs/media/hero.gif" width="800" alt="Two PDFs dropped on the ConvertIt home page, merged in the PDF Editor, pages reversed and saved">

</div>

---

## 👀 At a glance

Every clip below is a real run of the app, recorded by `npm run promo` (see [Demo clips and posters](#-demo-clips-and-posters)).

<table>
<tr><td width="50%" valign="top"><b>PDF</b><br><sub>Edit, merge, compress, sign, OCR, protect</sub><br><img src="docs/media/hero.gif" width="400" alt="Two PDFs merged in the PDF Editor"></td><td width="50%" valign="top"><b>Images</b><br><sub>Convert, resize, remove background, extend to 9:16</sub><br><img src="docs/media/images.gif" width="400" alt="A photo extended to a 9:16 story with a blurred or mirrored fill"></td></tr>
<tr><td width="50%" valign="top"><b>Video & Audio</b><br><sub>Convert, trim, merge, record, transcribe</sub><br><img src="docs/media/media.gif" width="400" alt="An AVI video converted to MP4"></td><td width="50%" valign="top"><b>Documents</b><br><sub>Word, Excel, PowerPoint, PDF and plain text</sub><br><img src="docs/media/documents.gif" width="400" alt="A Word document converted to PDF"></td></tr>
<tr><td width="50%" valign="top"><b>Data</b><br><sub>CSV, Excel, JSON, XML</sub><br><img src="docs/media/data.gif" width="400" alt="An Excel workbook opened in the CSV and Excel Viewer"></td><td width="50%" valign="top"><b>Text</b><br><sub>Redact, extract, count, Markdown</sub><br><img src="docs/media/text.gif" width="400" alt="The Text Redactor hiding a phone number, email and card number as they are typed"></td></tr>
<tr><td width="50%" valign="top"><b>Files & Security</b><br><sub>ZIP, encrypt, rename, checksums</sub><br><img src="docs/media/files.gif" width="400" alt="Five photos renamed with a pattern in Batch Rename"></td><td width="50%" valign="top"><b>Utilities</b><br><sub>QR codes, barcodes, colours, passwords</sub><br><img src="docs/media/utilities.gif" width="400" alt="A Code 128 barcode drawn as the text is typed"></td></tr>
<tr><td width="50%" valign="top"><b>Find any tool</b> · ⌘K / Ctrl+K<br><sub>The command palette, on every page</sub><br><img src="docs/media/palette.gif" width="400" alt="The command palette finding Remove background"></td><td width="50%" valign="top" align="center"><b>On your phone</b><br><sub>The same tools, laid out for touch</sub><br><img src="docs/media/phone.gif" width="200" alt="The home page and the PDF Editor on a phone"></td></tr>
</table>

---

## 🌟 Key Features

- 🔒 **Files stay in your browser:** every tool runs entirely on your device (WebAssembly, WebCodecs, Canvas and JavaScript) except two: the YouTube downloader and Chat with PDF use the server. Word and PowerPoint to PDF also send old binary `.doc` and `.ppt` files to the server, with a notice on the page.
- 🖼️ **Image Editor:** crop, resize, rotate and make passport photos (with background replacement), and export to a target file size for upload forms. [More below](#-image-editor).
- 💬 **Chat with PDF:** ask questions about a PDF and get streamed answers with clickable page citations. The PDF is searched on your device; only the matching excerpts go to Gemini. [More below](#-chat-with-pdf).
- 📄 **Office conversions in the browser:** Word, PowerPoint and Excel to PDF, and PDF to Word and Excel, without uploading the file. Carlito and Caladea stand in for Calibri and Cambria.
- 🎞️ **Media engine:** audio and video tools use Mediabunny with the browser's WebCodecs encoders. ffmpeg.wasm is downloaded only for files or formats the browser can't handle, such as AVI, WMA and AIFF.
- ✂️ **AI and OCR on your device:** background removal with the ORMBG model (ONNX), and OCR for scanned PDFs with tesseract.js (English). Models are served from this site.
- 🏷️ **Honest badges:** every tool says "Runs in your browser" or "Uses our server". Complex document conversions are marked `Best effort`. The home page and All tools count how many tools never upload your file.
- ⌘ **Find tools fast:** a `⌘K` / `Ctrl+K` command palette on every page, favourites (★), recently used tools, 8 categories with a "Works with" filter, related tools on every page, and a `?` shortcuts dialog. The home page takes any file you drop, choose or paste and suggests the tools that fit.
- 🔗 **Workflows:** save tool options as presets, chain one tool's output into the next, re-run past conversions from local history, and download a batch as one streamed ZIP.
- 📱 **Installable PWA:** works as an installed app, with an offline banner that says what still works, an update prompt when a new version is ready, Share → ConvertIt on Android and Open with → ConvertIt on computers ([how it works](https://convert-it.site/help/open-files)).
- ♿ **Accessibility checks:** Playwright runs axe scans in light and dark themes on the main pages and the newer tool pages, and a keyboard test tabs through every tool page. Each page has a skip link.
- 🧹 **Small, stateless backend:** no database and no logs of file names or URLs. Output files are deleted **60 seconds** after download or at the 15-minute TTL, and the scratch disk is wiped on every restart.
- 🚫 **No distractions:** no ads, no tracking cookies, no Google Fonts or CDNs, and no user accounts. The hosted site counts page views with cookieless [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy) (page path, referrer, country, browser); file names and contents are never sent.
- 🎛️ **Two themes:** **Obsidian Utility** (dark) and **Utilitarian Precision** (light), following the system setting.

---

## 📸 Image Editor

The Image Editor lives at `/tools/image-editor`. Drop a photo on the home page and pick Passport photo, Crop or Reduce to KB, and it opens with that photo loaded. Nothing is uploaded: decoding, cropping and encoding use the browser's canvas.

| Feature | Details |
|---|---|
| **Crop** | Drag handles or arrow keys. Presets: Free, 1:1, 4:5, 3:2, 16:9, 9:16. |
| **Social sizes** | Exact sizes for Instagram posts and stories, X/Twitter, Facebook, LinkedIn, YouTube thumbnails, banners and profile pictures. |
| **Passport photos** | India, US, UK, Schengen/EU, Canada and Australia sizes, with a face-guide oval sized to each country's head-height rule. Output at exact pixel size for 300 DPI. |
| **Passport background** | Replace the photo's background with white, off-white, light grey, light blue or any colour. Defaults to the colour each country asks for. The person is cut out in the browser (ORMBG). |
| **Print sheet** | Tiles as many passport copies as fit on a 6×4 in sheet, with cut lines. |
| **Rotate / flip / resize** | 90° rotation, horizontal and vertical flip, resize by pixels or percentage. |
| **Export** | JPG, PNG or WebP with a quality slider and a live size estimate. An optional **max file size (KB)** finds the highest quality that fits. |
| **Input** | JPG, PNG, WebP, AVIF, GIF, BMP and iPhone HEIC. EXIF orientation is applied. |

Passport sizes and head-height ranges are approximate guides. Check the official rules for the document you're applying for.

---

## 💬 Chat with PDF

Open **Documents → Chat with PDF**, choose a PDF with selectable text (up to 25 MB), then ask a question. Answers stream in with citations like `[p. 4]`; click one to open that page. **Stop** cancels generation.

**How it works**

1. **On your device:** PDF.js extracts the text. A browser worker splits it into page-numbered excerpts and embeds them with a quantized MiniLM model, served from this site. Excerpts and vectors are cached in IndexedDB, so reopening the same PDF is instant.
2. **Search:** each question is matched against the excerpts using embedding similarity plus exact keyword matches. The top five excerpts are selected.
3. **Answer:** the API forwards only the question, those excerpts and up to six recent messages to Gemini (`gemini-3.1-flash-lite` by default) and streams the answer back. ConvertIt does not log or store this content.

On the free tier, Google may use requests and responses to improve its products. See [Gemini API pricing and data use](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite).

**Troubleshooting**

| Message | What to do |
|---|---|
| *Could not run the local embedding model (…)* | The page already retries once with a fresh model download. If it still fails, press **Clear stored data** (it also clears the cached model) and try again. |
| *Invalid Gemini API Key* | Create a new key in [Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY` on the server. Gemini reports bad keys as HTTP 400, which the API maps to this message. |
| *Gemini Model Not Found* | `GEMINI_MODEL` names a model Google doesn't offer. Use a current model ID. |
| *Gemini Unavailable Here* | Google doesn't serve Gemini from the server's region. |
| *Gemini Rejected the Request* | The server log line `chat_provider_error` contains Google's exact message. |
| *Gemini Quota Exhausted* / *Rate Limit Reached* | The key hit its free-tier limit. Wait, or use another key. |

Password-protected PDFs need an unlocked copy. Scanned (image-only) PDFs need OCR first.

---

## 🏛️ Architecture

ConvertIt is an npm workspace with two apps:

- **`apps/web`:** the React 19 + TypeScript + Vite app. Every tool is an entry in the tool registry; its engine or page is loaded only when the tool is used. All conversions run here except the two server tools and old `.doc`/`.ppt` files.
- **`apps/api`:** a small FastAPI service (Python 3.12). It runs the YouTube downloader and subtitle export (yt-dlp + ffmpeg), streams Chat with PDF answers from Gemini, and converts old `.doc` and `.ppt` files with headless LibreOffice. Jobs go through an in-memory queue (Redis optional) with admission control and rate limits.

```mermaid
flowchart TD
    subgraph Client ["Client Browser (apps/web)"]
        UI["React 19 shell, TanStack Router, command palette"]
        Registry["Tool registry"]
        QueueStore["Zustand queue store"]

        subgraph BrowserEngines ["In-browser engines (loaded on first use)"]
            Media["Mediabunny (WebCodecs)\nffmpeg.wasm fallback\n(audio, video, trim, compress, GIF)"]
            PDF["pdf-lib, pdfjs-dist, qpdf WASM, tesseract.js, pptxgenjs\n(PDF Editor, viewer, annotate, sign, protect, OCR, repair)"]
            Office["docx-preview, pptx-renderer, ExcelJS, docx\n(Office to PDF, PDF to Word/Excel)"]
            Data["SheetJS, yaml\n(CSV, Excel, JSON, YAML)"]
            Images["Canvas, heic2any, ORMBG via ONNX\n(image tools, background removal)"]
            Text["marked, turndown, diff, fflate\n(Markdown, HTML, EPUB, text tools, ZIP)"]
            PDFChat["PDF.js → MiniLM worker → IndexedDB → top 5 excerpts"]
        end
    end

    subgraph Backend ["Ephemeral backend (apps/api)"]
        FastAPI["FastAPI app (Python 3.12)"]
        Admission["Admission control and rate limiter"]
        WorkerPool["Job runner pool (Heavy:1, YT:1, Light:2)"]
        DiskCleaner["60s cleanup loop"]

        subgraph ServerEngines ["Server engines"]
            YTDLP["yt-dlp + ffmpeg\n(YouTube download)"]
            LibreOffice["Headless LibreOffice\n(old .doc/.ppt to PDF only)"]
        end
    end

    subgraph External ["External services"]
        Gemini["Gemini chat completions"]
        YouTube["YouTube video and audio streams"]
    end

    UI --> Registry
    UI --> QueueStore
    QueueStore -- "Engine: browser" --> BrowserEngines
    QueueStore -- "Engine: server, or .doc/.ppt" --> FastAPI

    FastAPI --> Admission --> WorkerPool
    WorkerPool --> ServerEngines
    YTDLP -. "Canonical HTTPS only" .-> YouTube
    PDFChat -- "Question, matched text, recent turns" --> FastAPI
    Admission -- "Light slot" --> Gemini
    Gemini -- "Answer tokens via FastAPI" --> UI
    ServerEngines --> DiskCleaner
```

---

## 🛠️ Supported Tools Catalogue

The tools are grouped in 8 categories: PDF, Images, Video & Audio, Documents, Data, Text, Files & Security, and Utilities. Each tool is listed once below, under its main category; some also appear in other categories in the app (for example PDF to Word under PDF too). Everything runs **in your browser** except the two tools marked **Server**. A unit test (`tests/readmeCatalogue.test.ts`) fails if a tool in the registry is missing here, so the list can't fall behind. Open a category to see its tools.

<details>
<summary><b>PDF</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| PDF Editor | PDFs and JPG, PNG, WebP, HEIC and TIFF images (every page of a multi-page TIFF) | One PDF, only the selected pages, or one PDF per page (ZIP). Merge files, reorder (drag and drop), rotate, delete, duplicate and reverse pages, or keep only the odd or even ones. Replaces Merge, Split, Rotate, Remove Pages, Organize and Images to PDF; their old links open it | Browser (pdf.js + pdf-lib) |
| PDF to Images | Up to 20 PDFs | PNG, JPG or WebP at 72/150/300 DPI, all pages or a range (ZIP for several pages) | Browser (pdfjs-dist) |
| PDF Viewer | PDF | Read with thumbnails, zoom and text search, then open the PDF in another PDF tool | Browser (pdf.js) |
| Annotate PDF | PDF | Highlights, freehand drawing and comments saved as real PDF annotations (editable in Acrobat or Preview) | Browser (pdf.js + pdf-lib) |
| Scan to PDF | Photos of pages, or the camera (a Scan button in the top bar on phones and tablets) | One PDF, or JPG pictures (a ZIP for several pages): each photo straightened by its 4 corners, in colour, greyscale or black and white; the PDF on A4, Letter or the photo's size | Browser (pdf-lib) |
| PDF to PowerPoint | PDF | PPTX with one page picture per slide, a range of pages, page-sized or 16:9/4:3 slides | Browser (pdf.js + pptxgenjs) |
| Repair PDF | Damaged PDF | PDF rebuilt by qpdf, or by pdf-lib from the pages it can still read | Browser (qpdf WASM + pdf-lib) |
| PDF to Text | PDF with selectable text | TXT | Browser (pdfjs-dist) |
| Compress PDF | PDF | Smaller PDF: photos re-compressed, text kept | Browser (pdf-lib) |
| OCR PDF | Scanned PDF | Searchable PDF (invisible text layer) or TXT; English | Browser (tesseract.js) |
| Sign PDF | PDF | Drawn, typed or uploaded signature (paper removed from photos), text and date placed on any page | Browser (pdf.js + pdf-lib) |
| Protect PDF | PDF + password | AES-256 encrypted PDF | Browser (qpdf WASM) |
| Unlock PDF | Protected PDF + its password | PDF without a password | Browser (qpdf WASM) |
| Add Watermark | PDFs | Text or logo watermark: diagonal, centre, tiled or a corner, on all or some pages | Browser (pdf-lib) |
| Add Page Numbers | PDFs | Numbers at 6 positions, as "1", "Page 1", "1 of N" or "Page 1 of N" | Browser (pdf-lib) |
| Header & Footer | PDFs | Text in any of 6 header and footer slots, with `{page}`, `{pages}`, `{file}` and `{date}`; can skip a cover page | Browser (pdf-lib) |
| Flatten PDF Form | PDFs | Form answers turned into plain page content | Browser (pdf-lib) |
| PDF Metadata | PDF | View, edit or remove the title, author, dates and XMP metadata | Browser (pdf-lib) |
| Extract PDF Images | PDF | The pictures inside, JPEG copied as is, others as PNG (ZIP if several) | Browser |
| Markdown to PDF | Markdown (.md, .txt) | Typeset PDF with selectable text, A4 or Letter, sans or serif | Browser (marked + pdf-lib) |
| Text to PDF | Plain text (.txt, .log, .csv…) | PDF with selectable text, line breaks and spacing kept; A4, Letter, A5 or Legal, mono, sans or serif | Browser (pdf-lib) |
| HTML to PDF | HTML file | Typeset PDF with selectable text; scripts, styles and forms removed, nothing fetched from the web (only embedded images are kept) | Browser (pdf-lib) |
| Fill PDF Form | PDF form | Filled PDF, optionally flattened; text, checkbox, dropdown, list and radio fields with a live preview | Browser (pdf.js + pdf-lib) |
| Crop PDF | PDF | Crop drawn on the page or typed per edge, or white margins detected; all pages, one page or a range | Browser (pdf.js + pdf-lib) |
| Resize PDF Pages | PDFs | Pages fitted to A3, A4, A5, Letter, Legal or Tabloid, or a margin added around each page; text stays selectable | Browser (pdf-lib) |
| Merge Front & Back Scans | Two PDFs (fronts, backs) | One PDF in reading order; backs scanned last page first are reversed | Browser (pdf-lib) |
| N-up PDF | PDFs | 2, 4, 6 or 9 pages per sheet, across or down, with gap, margin and optional borders | Browser (pdf-lib) |
| Redact PDF | PDF | Pages with boxes rebuilt as images with the boxes burned in, so the hidden content is gone (those pages lose selectable text); other pages keep theirs | Browser (pdf.js + pdf-lib) |
| Compare PDFs | Two PDFs | Changed pixels in red page by page, a word-level text comparison, and a PDF of the changed pages | Browser (pdf.js + pdf-lib) |
| Change PDF Password | PDF | New or removed open password; print, copy and edit permissions (AES-256) | Browser (qpdf WASM) |

</details>

<details>
<summary><b>Images</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| Image Editor | JPG, PNG, WebP, AVIF, GIF, BMP, HEIC | JPG, PNG, WebP (crop, resize, rotate, passport, target KB) | Browser (Canvas) |
| Image Converter | PNG, JPG, WebP, AVIF, GIF, BMP, TIFF, HEIC | PNG, JPG, WebP, AVIF, GIF, BMP (GIF opens at its first frame, TIFF at its first page) | Browser (Canvas, @jsquash/avif, utif2, heic2any) |
| Compress Image | PNG, JPG, WebP, HEIC, AVIF, BMP, TIFF | JPG, WebP, PNG at Low / Balanced / High, or under a target size in KB; never larger than the original | Browser (Canvas) |
| HEIC to JPG | HEIC, HEIF | JPG, PNG | Browser (heic2any) |
| SVG to PNG | SVG | PNG, JPG, WebP (1×, 2×, 4×) | Browser (Canvas) |
| Resize Image | PNG, JPG, WebP, HEIC, AVIF, BMP, TIFF | Resized by percentage, or to exact pixels with the aspect ratio locked or not (also as a chained step) | Browser (Canvas) |
| Remove Background | Photos of people (JPG, PNG, WebP) | PNG/WebP with transparency, or a white/black background | Browser (ORMBG via ONNX) |
| Remove Photo Metadata | JPG, PNG, WebP | Same format without EXIF/GPS/XMP, pixels untouched | Browser |
| Image Metadata Viewer | JPG, PNG, WebP, HEIC, TIFF, AVIF | Camera, exposure, date and GPS; full list as CSV; optional clean copy | Browser |
| Redact Image | Photo | Blurred, pixelated or blacked-out areas; JPG, PNG or WebP without metadata | Browser (Canvas) |
| Watermark Image | Photos | Text or logo watermark in a corner, the centre, or tiled | Browser (Canvas) |
| Favicon Generator | PNG, JPG, WebP, SVG, GIF, BMP, AVIF | ZIP with favicon.ico, PNG icons, `site.webmanifest` and the `<link>` tags | Browser |
| Image to ICO | PNG, JPG, WebP, SVG, GIF, BMP, AVIF | Windows .ico with the chosen sizes (16–256 px) | Browser |
| Signature Extractor | Photo of a signature on paper | Transparent PNG cut to the ink | Browser (Canvas) |
| Remove White Background | Logos, signatures, product shots on a plain background | PNG/WebP with the background colour (detected or chosen) made transparent, with tolerance and edge softening | Browser (Canvas) |
| Stitch Images | Several photos | One image: stacked, side by side or a grid, with gap, background and alignment | Browser (Canvas) |
| Split Image | Photo | ZIP of tiles: a grid (e.g. 3 × 3 for Instagram) or carousel slides | Browser (Canvas + fflate) |
| Border & Rounded Corners | Photos | Border, rounded corners or a circle crop; transparent corners in PNG/WebP | Browser (Canvas) |
| GIF Maker | Several images | Animated GIF with frame time, width and looping | Browser (gifenc) |
| Compare Images | Two images | Slider and side-by-side views, and a difference image (PNG) with the share of changed pixels | Browser (Canvas) |
| Colour Palette from Image | Photos, SVG | Main colours with hex/RGB to copy, CSS variables, a PNG swatch strip | Browser |
| Image to Base64 | PNG, JPG, GIF, WebP, SVG, AVIF, BMP, ICO | Data URL, `<img>` tag and CSS background | Browser |
| SVG Optimizer | SVG | Smaller SVG (SVGO), scripts removed, with before/after size and preview | Browser (svgo) |
| Social Media Image Resizer | Photos | Instagram, X, LinkedIn, Facebook, YouTube, Pinterest and Open Graph sizes, cropped to fill or fitted on a background | Browser (Canvas) |
| Photo Filters | Photos | Black and white, sepia or invert, plus brightness, contrast and saturation, with a live preview | Browser (Canvas) |
| Add Text to Image | Photos | A caption in the chosen font, size, colour and position, with an optional box and outline; live preview | Browser (Canvas) |
| Screenshot Beautifier | Screenshots | The screenshot on a gradient or solid background with padding, rounded corners, a shadow and an optional window frame | Browser (Canvas) |
| Image Extender | Photos | The whole photo in a 9:16 Story, 4:5 post, square or custom ratio, the space filled with a blurred copy, mirrored edges, edge colours or one colour; live preview | Browser (Canvas) |

</details>

<details>
<summary><b>Video & Audio</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| Audio Converter | MP3, WAV, AAC, FLAC, OGG, Opus, WebM, M4A, WMA, AIFF | MP3, WAV, AAC, FLAC, OGG (Opus), Opus (.opus), WebM (audio only), M4A | Browser (Mediabunny; ffmpeg.wasm for WMA/AIFF) |
| Video Converter | MP4, WebM, MOV, MKV, M4V, AVI, WMV, FLV, 3GP, MPG, GIF | MP4, WebM, MOV, MKV, at the original size or 1080p, 720p or 480p (never enlarged); up to 10 files at once | Browser (Mediabunny; ffmpeg.wasm for AVI, WMV, FLV, 3GP and MPG) |
| Video to GIF | MP4, WebM, MOV, MKV, M4V | GIF, from a chosen start time and length | Browser (Mediabunny + gifenc) |
| Extract Audio from Video | MP4, WebM, MOV, MKV, M4V, AVI, WMV, FLV, 3GP, MPG | MP3, M4A, WAV | Browser (Mediabunny; ffmpeg.wasm for older formats) |
| Trim Video | MP4, WebM, MOV, MKV, M4V | A clip, same format; fast cut without re-encoding, or exact cut | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Compress Video | MP4, WebM, MOV, MKV, M4V | Smaller video, by target size or quality, with optional resolution cap | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Trim Audio | MP3, WAV, M4A, AAC, FLAC, OGG, Opus, WebM | Selected part with optional fades; same format, MP3, WAV or M4A | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Crop & Rotate Video | MP4, WebM, MOV, MKV, M4V | Cropped (drawn on the preview, or 16:9, 9:16, 1:1, 4:5), rotated, flipped or smaller video | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Remove Audio from Video | MP4, WebM, MOV, MKV, M4V | The same video without sound, copied without re-encoding | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Change Speed | Video or audio | 0.25× to 4×, keeping the pitch of voices and music | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Volume & Normalise | Video or audio | Louder or quieter by dB, or normalised to −14, −16 or −23 LUFS | Browser (Mediabunny + Web Audio; ffmpeg.wasm fallback) |
| Merge Audio | MP3, WAV, M4A, AAC, FLAC, OGG, Opus, WebM | One file, in your order, with an optional crossfade; MP3, WAV, M4A or OGG | Browser (Web Audio + Mediabunny) |
| Merge Videos | MP4, WebM, MOV, MKV, M4V | One video in your order; clips that match are joined without re-encoding, others are re-encoded to the first clip's size with silence added where a clip has no sound | Browser (Mediabunny; ffmpeg.wasm fallback) |
| Add Subtitles to Video | A video and an SRT or VTT file | MP4 with the subtitles as a selectable track (mov_text), or MKV (SRT); the video is copied, not re-encoded | Browser (ffmpeg.wasm) |
| Frame Extractor | MP4, WebM, MOV, MKV, M4V, GIF | One frame, a frame every N seconds (ZIP) or a contact sheet; PNG or JPG | Browser (Mediabunny + Canvas) |
| Voice Recorder | Your microphone (or a recording made earlier) | Paused and resumed, trimmed, saved as MP3, M4A, WAV or OGG | Browser (MediaRecorder + Mediabunny) |
| Screen Recorder | Your screen, window or tab, with optional microphone and tab/system sound | WebM or MP4, trimmed before saving | Browser (MediaRecorder; desktop browsers only) |
| Transcribe Audio & Video | Video or audio | Text with timings as TXT, SRT or VTT; optional translation to English | Browser (Whisper tiny, 41 MB model downloaded once) |
| YouTube Downloader (`/tools/youtube`) | Canonical YouTube URL | MP4 (up to 1080p), MP3, M4A, Opus, WAV; subtitles, auto-captions and chapters as SRT, VTT or TXT | **Server** (yt-dlp + ffmpeg), best effort |

</details>

<details>
<summary><b>Documents</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| Word to PDF | DOCX, DOC | PDF, text selectable and searchable | Browser (docx-preview); old .doc files on the server (LibreOffice) |
| PowerPoint to PDF | PPTX, PPT | PDF, one page per slide | Browser (pptx-renderer); old .ppt files on the server (LibreOffice) |
| Excel to PDF | XLSX, XLS, ODS | PDF, text selectable and searchable | Browser (ExcelJS + SheetJS) |
| PDF to Word | PDF with selectable text | Word (.docx): text, headings, bold, italic, colours, pictures and ruled tables; two-column pages read in order. Best effort | Browser (pdf.js + docx) |
| PDF to Excel | PDF tables | Excel (.xlsx) or CSV; lattice (ruled) or stream (lined-up) tables. Best effort | Browser (pdf.js + SheetJS) |
| Chat with PDF | PDF with selectable text | Streamed answer with clickable citations | Browser search, **Server** generation (Gemini) |
| EPUB Converter | EPUB | Markdown, HTML or PDF, chapters in reading order, pictures included. Markdown with pictures comes as a ZIP with an `images` folder. DRM-protected books get a clear error | Browser (fflate + turndown) |
| Word to Text & HTML | DOCX | Plain text, clean HTML or Markdown, keeping headings, lists, links (web and email only) and tables | Browser (fflate + DOMParser) |
| Markdown to EPUB | Markdown (.md, .txt) | EPUB 3 e-book, one chapter per top-level heading; title, author and language options | Browser (marked + fflate) |

</details>

<details>
<summary><b>Data</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| Excel to CSV | XLSX, XLS, ODS | CSV | Browser (SheetJS) |
| CSV to Excel | CSV, TSV | XLSX | Browser (SheetJS) |
| JSON to CSV | JSON array of objects | CSV | Browser (SheetJS) |
| CSV to JSON | CSV, TSV | JSON objects, or row arrays when there's no header row | Browser (SheetJS) |
| Excel to JSON | XLSX, XLS, ODS | JSON (first sheet, or all sheets keyed by name) | Browser (SheetJS) |
| JSON to Excel | JSON records | XLSX | Browser (SheetJS) |
| JSON Formatter | Typed, pasted or opened JSON | Pretty-printed or minified JSON, a collapsible tree, errors with line and column | Browser |
| YAML ⇄ JSON | YAML or JSON | JSON or YAML; the direction is detected | Browser (yaml) |
| CSV & Excel Viewer | CSV, TSV, XLSX, XLS, ODS | A sortable, filterable table with column stats | Browser (SheetJS) |
| XML ⇄ JSON | XML or JSON | JSON or XML; attributes as `@name` keys, arrays for repeated elements; invalid XML shown with line and column | Browser (DOMParser) |
| CSV Cleaner | CSV, TSV or pipe-separated text | Trimmed cells, empty rows, columns and duplicates removed, columns split or merged; comma, semicolon, tab or pipe out | Browser |
| Merge or Split Spreadsheets | CSV, TSV, XLSX, XLS, ODS | One sheet (columns matched by header), one workbook, or each sheet as its own file in a ZIP | Browser (SheetJS, fflate) |
| JSON Diff | Two JSON documents | Added, removed and changed keys with their paths, as a table, CSV or JSON report | Browser |

</details>

<details>
<summary><b>Text</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| Markdown to HTML | Markdown (.md) | Clean HTML | Browser (marked) |
| HTML to Markdown | HTML file | Clean Markdown (.md) | Browser (turndown) |
| Word & Character Counter | Typed or pasted text, or a text file | Words, characters, sentences, paragraphs, reading and speaking time, live | Browser |
| Case Converter | Typed or pasted text, or a text file | UPPER, lower, Title, Sentence, camelCase, PascalCase, snake_case, kebab-case, CONSTANT_CASE | Browser |
| Text Diff | Two texts | Added and removed text, by line, word or character | Browser (diff) |
| Text Cleaner | Typed or pasted text, or a text file | Trimmed, de-duplicated, sorted text with fixed line endings | Browser |
| Find & Replace | Typed or pasted text, or a text file | Replaced text with a match count and a preview; plain text or regular expressions, case and whole-word options (a search is stopped after 2 seconds) | Browser (Web Worker) |
| SRT ⇄ VTT Subtitles | SRT or VTT | VTT or SRT; the direction is detected, with an optional timing shift | Browser |
| Text Redactor | Typed or pasted text, or a text file | Emails, phone numbers, card numbers (Luhn-checked), links, IP addresses and custom words hidden as blocks, labels or partly shown | Browser |
| Extract Emails, Links & Numbers | Typed or pasted text, or a text file | A de-duplicated list of emails, links or numbers; numbers also show their sum and average | Browser |
| Markdown Editor | Typed Markdown, or a .md file | Live preview; save as .md, HTML or PDF | Browser (marked, pdf-lib) |

</details>

<details>
<summary><b>Files & Security</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| Create ZIP | Any files | ZIP archive | Browser (fflate) |
| Extract ZIP, TAR & GZ | ZIP, TAR, TAR.GZ, TGZ, GZ | Contents list (CSV) and a download for each file; a .gz is limited to 1 GB unpacked | Browser (fflate, own tar reader) |
| Batch Rename Files | Any files | The same files renamed by a pattern (`{name}`, `{n}`, `{date}`, `{modified}`, `{ext}`), find and replace and case options, as a ZIP | Browser (fflate) |
| File Hash & Checksum | Any files | SHA-256, SHA-1 or SHA-512, checked against an expected hash | Browser |
| Encrypt & Decrypt Files | Any file up to 250 MB and a password | An encrypted `.cvte` file (AES-256-GCM, PBKDF2-SHA-256 with 600,000 rounds), and back. A lost password can't be recovered | Browser (Web Crypto) |
| File Type Detector | Any files | The real type from the first bytes (magic numbers) and whether the extension matches; the home page drop warns about mismatches too | Browser |

</details>

<details>
<summary><b>Utilities</b></summary>

| Tool | Input | Output | Engine |
|---|---|---|---|
| QR Code Generator | Link, text, Wi-Fi network or contact card | PNG or SVG | Browser (qrcode) |
| Base64 Encode & Decode | Text or files | Base64 (standard, URL-safe or data: URL), or decoded text or file | Browser |
| QR Code Scanner | A picture, or the camera | The code's text; links, Wi-Fi details, email and phone shown, never opened automatically | Browser (BarcodeDetector, jsQR) |
| Password Generator | Length, character sets, or a number of words | Random passwords or passphrases with a strength estimate | Browser (Web Crypto) |
| URL Encode & Decode | A URL, query string or text | Encoded or decoded text, the URL's parts and a table of query parameters | Browser |
| JWT Decoder | A JSON Web Token | Header and payload as JSON, expiry in local time. Does not verify the signature | Browser |
| Barcode Generator | Text or a number | Code 128, EAN-13, EAN-8, UPC-A, Code 39, ITF-14 or Codabar as PNG or SVG | Browser (JsBarcode) |
| Colour Picker & Converter | A colour, typed or picked | HEX, RGB, HSL, HSV, CMYK and OKLCH values, and a WCAG contrast check; the system colour picker where the browser has one | Browser |
| Timestamp Converter | A Unix timestamp (s, ms, µs, ns) or a date | ISO 8601, your local time, and the time in other time zones | Browser |

</details>

### Adding a tool

Every tool is one registry entry; search, the command palette, All tools, the home page suggestions, the tool page, its static page for search engines and the sitemap are all built from it. The original tools are in `apps/web/src/features/registry/tools.ts`. New tools go in per-group files, so a group can change without touching the others. The groups are `pdf`, `image`, `dataText`, `files` and `media` (paths below are under `apps/web/src/`):

| What | Where |
|---|---|
| Registry entry (and new engine ids in `ENGINE_IDS`) | `features/registry/groups/<group>.ts` |
| Converter engine loader | `features/engines/groups/<group>.ts` |
| Instant (simple) tool loader | `tools/instant/groups/<group>.ts` |
| Custom page | `tools/pages/<group>.ts` |
| Icon | `components/tool/icons/<group>.ts` |

Registry files import types only, because `vite.config.ts` reads the registry at build time. There are three kinds of tool:

- **Converter** (file in, file out: convert, compress, watermark, …): set `engine: { kind: 'browser', id: '<engine-id>' }`, list the id in the group's `ENGINE_IDS`, and add a loader that returns a `BrowserEngine` (for example `features/engines/ebook/engines.ts`). The shared tool page gives it the queue, options, presets, chaining, history and ZIP download.
- **Instant** (type, paste or open a file and see the result as you go): set `engine: { kind: 'browser', id: 'instant' }` and an `instant` block, write `tools/instant/<name>.ts` exporting an `InstantTool` (`run(input, options)` returns results such as text blocks with Copy/Download, a stats grid, a table or a file), and add its loader. A test fails if an instant tool has no loader.
- **Custom page** (an editor or viewer that needs its own UI, such as Redact Image, CSV & Excel Viewer or Trim Video): set `customPage: true` and add a lazily loaded component to `tools/pages/<group>.ts`; it receives the tool's registry entry as `tool`.

The registry tests run `features/registry/validate.ts` over every entry: unique ids, known engine ids, valid categories, inputs, outputs and limits.

---

## 🚀 Quickstart

### Prerequisites
- **Node.js:** 22 (the version CI uses)
- **Python:** 3.12+
- **FFmpeg:** installed on your system for the YouTube downloader (e.g. `brew install ffmpeg` or `apt install ffmpeg`)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/Joel-Joseph-George/convert-it.git
cd convert-it
npm install
```

### 2. Run the Backend API

To enable Chat with PDF, create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey) and set it in `apps/api/.env` before starting the API. For free-tier usage, use a project on Google's free plan. The other tools work with the key omitted, and only the YouTube downloader, Chat with PDF and old `.doc`/`.ppt` files need the API at all.

```dotenv
GEMINI_API_KEY=your_key_here
GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
GEMINI_MODEL=gemini-3.1-flash-lite
```


```bash
cd apps/api
python3.12 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"

# Start API on port 8000
uvicorn app.main:app --reload --port 8000
```

### 3. Run the Frontend App
```bash
# In a new terminal (root or apps/web)
cd apps/web
npm run dev
```
Open **[http://localhost:5173](http://localhost:5173)** in your browser.

See [Chat with PDF](#-chat-with-pdf) for how to use it. `npm run dev` and `npm run build` fetch the pinned MiniLM model (`public/vendor/models/`) and the background-removal model (`public/vendor/bg-models/`) on first run (`npm run chat-assets -w web` does the same on its own, skipping files already present). The built site serves the model and WASM files from its own origin.

---

## 🐳 Docker Deployment

The repository includes a production-ready, multi-stage, non-root Dockerfile.

### Run with Docker Compose (Default In-Memory Queue)

Compose reads `GEMINI_API_KEY`, `GEMINI_BASE_URL` and `GEMINI_MODEL` from the repository-root `.env` or the shell. Copy `.env.example` to `.env` and replace the key placeholder to enable generation. Compose runs the API. Serve the frontend separately with its generated `vendor/` directory.

```bash
docker compose up --build
```

### Run with Redis Backend Profile
```bash
docker compose --profile redis up --build
```

### LibreOffice (old `.doc` and `.ppt` files)

The image installs headless LibreOffice by default. It is used only when someone gives Word to PDF a `.doc` file or PowerPoint to PDF a `.ppt` file; `.docx`, `.pptx` and Excel files are converted in the browser. To build a smaller image without it:

```bash
docker build --build-arg INSTALL_LIBREOFFICE=false -t convertit-api apps/api
```

Without LibreOffice, `GET /api/limits` reports those tools as unavailable on the server, and the web app says old `.doc` and `.ppt` files can't be converted.

If your network uses a private CA for PyPI, pass a trusted public CA bundle to the build with `--secret id=pip_ca,src=/path/to/ca-bundle.pem`. BuildKit mounts it only while pip installs dependencies.

---

## 🧪 Testing & Verification

These are the checks CI runs (`.github/workflows/ci.yml`), in the same order.

```bash
# ------------------------------
# Frontend (apps/web)
# ------------------------------
cd apps/web
npm run lint          # ESLint 9 (zero warnings allowed)
npm run type-check    # Strict TypeScript (tsc --noEmit)
npm run test          # Vitest unit and component tests
npx playwright install --with-deps chromium
npm run chat-assets   # Fetch the MiniLM and background-removal models
npm run build         # Production build (the PWA e2e tests serve it)
E2E_SKIP_BUILD=1 npm run test:e2e   # Playwright end-to-end tests (axe, keyboard and 10 screen sizes), split over 4 machines in CI
npm audit --audit-level=high --omit=dev

# Optional, not in CI: top-5 hit rate on ten Chat with PDF fixture questions
npm run eval:retrieval

# ------------------------------
# Backend (apps/api)
# ------------------------------
cd apps/api
ruff check app tests
ruff format --check app tests
mypy app tests        # Strict mode
pytest
docker build -t convertit-api:ci -f Dockerfile .
pip-audit --skip-editable
```

At v0.4.0 the suites hold 381 Vitest tests in 46 files, 220 Playwright tests and 109 pytest tests.

---

## 🎥 YouTube Operations & Smoke Test

YouTube frequently updates player configurations. Keep the installation fresh using the provided scripts:

```bash
# Verify YouTube extraction on candidate server IP
python scripts/youtube_smoke_test.py

# Bump yt-dlp to latest stable release
./scripts/bump_ytdlp.sh
```

---

## 🎬 Demo clips and posters

`apps/web/scripts/promo.mjs` drives the real app with Playwright, records each flow and turns it into clips with ffmpeg. Run it against a dev server or a preview before each release, so the clips show the current UI:

```bash
cd apps/web
npm run dev                        # in another terminal
npm run promo                      # every clip, both posters and both promo videos (needs ffmpeg)
npm run promo -- --only hero,text  # just some clips; add posters to redraw the posters
npm run share-images               # the 1200 × 630 link preview (public/og-image.png)
```

| File | What it is |
|---|---|
| `docs/media/*.gif` | The README loops above (800 px wide, a few hundred KB each) |
| `docs/media/clips/*.mp4` | The same clips as MP4 for the web and the portfolio |
| [`docs/media/poster-16x9.png`](docs/media/poster-16x9.png) | 1920 × 1080 poster (at the top of this README, under the title) |
| [`docs/media/poster-9x16.png`](docs/media/poster-9x16.png) | 1080 × 1920 poster for stories (laptop and phone, like the 16:9 one) |
| [`docs/media/promo-16x9.mp4`](docs/media/promo-16x9.mp4) | About 30 s: title, merge PDFs, extend a photo, the command palette, end card |
| [`docs/media/promo-9x16.mp4`](docs/media/promo-9x16.mp4) | About 17 s for stories: title, the app on a phone, end card |

The posters and the share image state no tool count, so they never go out of date: they say what ConvertIt does (everyday PDF, photo, video and document tools, all in the browser, nothing uploaded).

---

## 📖 Documentation Index

- 📋 **[Project Roadmap & Backlog](docs/ROADMAP.md):** completed work by release, planned work and the maintenance checklist.
- 📈 **[Progress Ledger](docs/PROGRESS.md):** build log from Phase 0 onwards, with a section per larger pull request.
- 🎨 **[Design Notes & Tokens](docs/DESIGN_NOTES.md):** Obsidian Utility and Utilitarian Precision specifications.
- 🔌 **[API Documentation](docs/API.md):** endpoints, admission controls, error codes and SSE streaming.
- 🖥️ **[API Service Notes](apps/api/README.md):** running the YouTube downloader on a hosted server (cookies, proxy, Deno).
- 🔒 **[Security & Hosting](docs/SECURITY.md):** security headers and CSP, server limits, the pre-1.0 audit and the hosting plan.
- 📦 **[Third-Party Inventory](docs/THIRD_PARTY.md):** dependencies, versions and licenses.
- 🔬 **[Jellykit R&D](docs/research/jellykit-rnd.md):** research behind the browser-first move and the tool plan.

---

## 📜 License

ConvertIt's own code is released under the [MIT License](LICENSE).  
Third-party libraries keep their own licenses (for example ffmpeg.wasm core is GPL-2.0+ and Mediabunny is MPL-2.0); all of them are catalogued in [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
