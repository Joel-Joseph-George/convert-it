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

[Why ConvertIt](#-why-convertit) • [See it in action](#-see-it-in-action) • [Highlights](#-highlights) • [All tools](#-supported-tools-catalogue) • [Privacy](#-how-it-stays-private) • [For developers](#-for-developers) • [Roadmap](docs/ROADMAP.md)

**[Open ConvertIt → convert-it.site](https://convert-it.site)** · free · runs in your browser, nothing uploaded · no ads, no sign-up

</div>

---

## ✨ Why ConvertIt

- 🔒 **Your files stay on your device.** Nearly every tool runs in the browser, so there is nothing to upload and nothing to wait for. Each tool says plainly whether it runs in your browser or uses our server.
- 🆓 **Free, with no ads and no sign-up.** No accounts, no tracking cookies, no watermarks on your files.
- 📱 **Made for laptops and phones.** The layout adapts to touch, phones get a Scan button in the top bar, and it installs as an app that opens files from other apps.
- ✈️ **Works offline.** Once installed, the browser tools keep working without a connection.
- 🧩 **Open source.** MIT licensed; every library it uses is listed with its licence.

## 🎬 See it in action

<div align="center">
<img src="docs/media/hero.gif" width="800" alt="Two PDFs dropped on the ConvertIt home page, merged in the PDF Editor, pages reversed and saved"><br>
<sub>Two PDFs dropped on the home page, merged, reordered and saved, without leaving the browser.</sub>
</div>

### 👀 At a glance

Every clip is a real run of the app, recorded by a script (see [Demo clips and posters](docs/DEVELOPMENT.md#demo-clips-and-posters)).

<table>
<tr><td width="50%" valign="top"><b>PDF</b><br><sub>Edit, merge, compress, sign, OCR, protect</sub><br><img src="docs/media/sign.gif" width="400" alt="A signature drawn and placed on a PDF, the date added below it, and the signed PDF saved"></td><td width="50%" valign="top"><b>Images</b><br><sub>Convert, resize, remove background, extend to 9:16</sub><br><img src="docs/media/images.gif" width="400" alt="A photo extended to a 9:16 story with a blurred or mirrored fill"></td></tr>
<tr><td width="50%" valign="top"><b>Video & Audio</b><br><sub>Convert, trim, merge, record, transcribe</sub><br><img src="docs/media/media.gif" width="400" alt="An AVI video converted to MP4"></td><td width="50%" valign="top"><b>Documents</b><br><sub>Word, Excel, PowerPoint, PDF and plain text</sub><br><img src="docs/media/documents.gif" width="400" alt="A Word document converted to PDF"></td></tr>
<tr><td width="50%" valign="top"><b>Data</b><br><sub>CSV, Excel, JSON, XML</sub><br><img src="docs/media/data.gif" width="400" alt="An Excel workbook opened in the CSV and Excel Viewer"></td><td width="50%" valign="top"><b>Text</b><br><sub>Redact, extract, count, Markdown</sub><br><img src="docs/media/text.gif" width="400" alt="The Text Redactor hiding a phone number, email and card number as they are typed"></td></tr>
<tr><td width="50%" valign="top"><b>Files & Security</b><br><sub>ZIP, encrypt, rename, checksums</sub><br><img src="docs/media/files.gif" width="400" alt="Five photos renamed with a pattern in Batch Rename"></td><td width="50%" valign="top"><b>Utilities</b><br><sub>QR codes, barcodes, colours, passwords</sub><br><img src="docs/media/utilities.gif" width="400" alt="A Code 128 barcode drawn as the text is typed"></td></tr>
<tr><td width="50%" valign="top"><b>Find any tool</b> · ⌘K / Ctrl+K<br><sub>The command palette, on every page</sub><br><img src="docs/media/palette.gif" width="400" alt="The command palette finding Remove background"></td><td width="50%" valign="top" align="center"><b>On your phone</b><br><sub>The same tools, laid out for touch</sub><br><img src="docs/media/phone.gif" width="200" alt="The home page and the PDF Editor on a phone"></td></tr>
</table>

---

## 🌟 Highlights

### 📄 PDF Editor and signing
Merge, reorder, rotate, split and delete pages in one place, then sign: draw, type or upload a signature (a photo of one on paper has the paper removed), add the date and drag everything into place. Compress, protect, redact, OCR and fill forms too.

### 📸 Image Editor and passport photos
Drop a photo on the home page and pick Passport photo, Crop or Reduce to KB.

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

### 🖼️ Image extender
Fit a whole photo into a 9:16 Story, a 4:5 post or a square without cropping. The space is filled with a blurred copy, mirrored edges or colour, with a live preview.

### 📷 Scan to PDF
On a phone, tap **Scan** in the top bar, take photos of the pages, and each one is straightened by its corners. Save one PDF, or the pages as JPG pictures.

### 🎞️ Video and audio
Convert, trim, crop, merge and compress video and audio with the browser's own encoders (WebCodecs). Older formats such as AVI, WMV and FLV fall back to ffmpeg.wasm, downloaded only when needed. Record your voice or screen, and transcribe speech on your device.

### 💬 Chat with PDF
Ask questions about a PDF and get answers with clickable page citations. The PDF is searched on your device; only the question and the few matching excerpts go to the server for the answer. [How it works](docs/ARCHITECTURE.md#chat-with-pdf).

### ⌘ Find any tool fast
A `⌘K` / `Ctrl+K` command palette on every page, favourites, recently used tools, presets, and chaining one tool's output into the next. The home page takes any file you drop and suggests the tools that fit.

---

## 🛠️ Supported Tools Catalogue

The tools are grouped by category: PDF, Images, Video & Audio, Documents, Data, Text, Files & Security, and Utilities. Each tool is listed once below, under its main category; some also appear in other categories in the app (for example PDF to Word under PDF too). Everything runs **in your browser** except the two tools marked **Server**. A unit test (`tests/readmeCatalogue.test.ts`) fails if a tool in the registry is missing here, so the list can't fall behind. Open a category to see its tools.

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
| Word to PowerPoint | DOCX | PPTX: a slide per section with its key points (picked by sentence ranking, no AI), pictures, tables and the full text as speaker notes; edit, reorder, undo and pick a theme before downloading | Browser ([doc-to-slides](https://github.com/Joel-Joseph-George/doc-to-slides), our open-source package on npm: mammoth + TextRank; pptxgenjs) |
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

---

## 🔐 How it stays private

The tools run in your browser with WebAssembly, WebCodecs, Canvas and on-device AI models served from this site. Only three things use the server: the YouTube downloader, the answers in Chat with PDF, and old `.doc`/`.ppt` files. The server keeps no database and no logs of file names, and deletes output 60 seconds after download. The hosted site counts page views with cookieless [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy); file names and contents are never sent. More in [Architecture](docs/ARCHITECTURE.md) and [Security](docs/SECURITY.md).

---

## 💻 For developers

```bash
git clone https://github.com/Joel-Joseph-George/convert-it.git
cd convert-it
npm install
npm run dev          # http://localhost:5173
```

Only the YouTube downloader, Chat with PDF and old `.doc`/`.ppt` files need the API. To run it, use Docker, or test everything, see [Development](docs/DEVELOPMENT.md).

## 📖 Documentation

- 🏛️ **[Architecture](docs/ARCHITECTURE.md):** how it is built, the tech stack, Chat with PDF, and how to add a tool.
- 🧑‍💻 **[Development](docs/DEVELOPMENT.md):** setup, Docker, tests, YouTube operations, and recording the demo clips.
- 🩺 **[Troubleshooting](docs/TROUBLESHOOTING.md):** Chat with PDF errors and other fixes.
- 📋 **[Project Roadmap & Backlog](docs/ROADMAP.md):** completed work by release, planned work and the maintenance checklist.
- 📈 **[Progress Ledger](docs/PROGRESS.md):** build log from Phase 0 onwards, with a section per larger pull request.
- 🎨 **[Design Notes & Tokens](docs/DESIGN_NOTES.md):** Obsidian Utility and Utilitarian Precision specifications.
- 🔌 **[API Documentation](docs/API.md):** endpoints, admission controls, error codes and SSE streaming.
- 🖥️ **[API Service Notes](apps/api/README.md):** running the YouTube downloader on a hosted server (cookies, proxy, Deno).
- 🔒 **[Security & Hosting](docs/SECURITY.md):** security headers and CSP, server limits, the pre-1.0 audit and the hosting plan.
- 📦 **[Third-Party Inventory](docs/THIRD_PARTY.md):** dependencies, versions and licenses.
- 🔬 **[R&D: a browser-first file toolkit](docs/research/browser-first-rnd.md):** the market survey, browser engine spikes and the tool and platform plan behind the browser-first move.

---

## 📜 License

ConvertIt's own code is released under the [MIT License](LICENSE).  
Third-party libraries keep their own licenses (for example ffmpeg.wasm core is GPL-2.0+ and Mediabunny is MPL-2.0); all of them are catalogued in [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
