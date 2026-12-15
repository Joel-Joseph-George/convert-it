# R&D: a browser-first file toolkit

Date: 2026-12-03 · Scope: a survey of popular online file tool sites (PDF, image, media, data and text tools), how browser-only tools are built, spikes for moving our server tools into the browser, and the tool and platform plan that came out of it.

## 1. Summary

- The large tool sites list several hundred tools each. After removing duplicates (the same tool is often listed in 2–3 categories) and one-page-per-variant entries (camelCase, snake_case… as separate tools), far fewer distinct tools remain.
- About **90 are worth adding** to Convert-it (tables in section 4). The rest are gimmicks (fancy text, photo effects), niche references (HTTP headers, git commands), or everyday calculators that don't fit a file-tools site (BMI, EMI, tip, pomodoro).
- Everything we'd add runs in the browser: no server compute and no upload, using libraries we mostly already ship (pdf-lib, pdfjs, qpdf-wasm, SheetJS, ffmpeg.wasm, fflate, exifr, marked).
- **5 of our 7 server tools can move to the browser.** This is backed by working spikes (section 3): Word, PowerPoint and Excel to PDF are good; PDF to Excel is exact on ruled tables; PDF to Word works at a basic level. Chat with PDF and YouTube stay on Render as premium tools.
- Where we are already ahead of most of them: background removal (AI), OCR (browser-only sites often can't OCR scanned PDFs), Chat with PDF, PDF to Word/Excel, YouTube, signature cleanup in Sign PDF, and passing files between tools (`handoff.ts`).

## 2. How browser-only tool sites are built (observed)

| Area | What we saw |
| --- | --- |
| Framework | Next.js (Turbopack chunks under `/_next/static/chunks/`), static pages per tool at `/tools/<slug>/` |
| Processing | A typical browser-only site's privacy page says: JavaScript, WebAssembly, Canvas, Web Workers, OffscreenCanvas, Web Crypto, optional File System Access. "No API routes, no server functions." |
| Storage | IndexedDB for favorites, recent tools, recent-file thumbnails (can be turned off), optional "keep copies", saved projects. Nothing synced. |
| Offline | Assets cached after the first visit (claimed) |
| Analytics | Self-hosted Umami, no cookies |
| Money | Sponsor slots + Buy Me a Coffee |
| Commonly stated limits | Memory on very large files; HEIC and encrypted PDFs not everywhere; client-side PDF compression can trail desktop tools; no offline OCR for scanned PDFs |

### Word / PowerPoint to PDF (a common browser approach)

1. A DOCX is rendered to HTML with **docx-preview** (`renderAsync(..., { breakPages: true, renderHeaders: true, renderFooters: true, renderFootnotes: true, ... })`). A PPTX is rendered with **pptx-preview** (`init(el, { width: 960, height: 540, mode: 'list' }).preview(file)`).
2. The HTML is cleaned: remove scripts, iframes, forms and `on*` attributes; swap Wingdings/Symbol bullet glyphs for Unicode.
3. `@page` CSS is added, sized to the document (from the first `section.docx`) or 960×540 px for slides, with one page break per page or slide.
4. The HTML goes into a hidden iframe and **"Save as PDF" calls `iframe.contentWindow.print()`**. The user then picks "Save as PDF" in the browser's print dialog.

So the PDF is made by the browser's own print engine: text stays selectable, and no server is involved. Downsides: there's no one-click download (the user goes through the print dialog), layout is close but not exact on complex files, old `.doc` isn't supported, and batch conversion isn't possible.

### Video tools (a common browser approach)

Trim Video uses `video.captureStream()` + `MediaRecorder`: it **plays the clip and records it in real time**, so output is WebM and a 2-minute clip takes 2 minutes. We use ffmpeg.wasm, which is more capable (MP4 and any codec) but heavy: `ffmpeg-core.wasm` is 32.2 MB raw (10.2 MB gzip), software-only, and the project has had no release since 2025-04.

**Plan for the media engine:** use **Mediabunny** (WebCodecs, MPL-2.0, about 193 KB gz before tree-shaking). It reads and writes MP4/MOV, WebM, MKV, Ogg, MP3, WAV, AAC and FLAC, and uses hardware encoding. Its own benchmark says about 60× faster than ffmpeg.wasm (vendor numbers, not ours). Gate each job on `VideoEncoder.isConfigSupported()` / `AudioEncoder.isConfigSupported()` and fall back to ffmpeg.wasm, loaded lazily, for unsupported browsers and unusual inputs (AVI, WMV, FLV).

Browser gaps: Firefox can't encode AAC, so use Opus/WebM there or Mediabunny's WASM AAC add-on. Safari only gained AudioEncoder in Safari 26.

## 3. Our server tools: moving them to the browser

**Decision (2026-12-03):** Chat with PDF and the YouTube downloader stay on the Render backend as premium features. Everything else should run in the browser.

| Our tool | Server engine now | Browser engine (tested) | Result | Verdict |
| --- | --- | --- | --- | --- |
| Word to PDF | LibreOffice | **docx-preview** → HTML → print | Good on text, headings, colors, tables, images, headers/footers (needs 2 fixes, below) | **Move** |
| PowerPoint to PDF | LibreOffice | **@aiden0z/pptx-renderer** → HTML/SVG → print | Very good: bullets, shapes, gradients, styled tables and native charts all correct | **Move** |
| Excel to PDF | LibreOffice | **ExcelJS** → our own styled HTML → print | Good: fills, bold, colors, widths, number alignment, merged cells, header row repeats on every page | **Move** |
| PDF to Excel | pdfplumber | **pdfjs** ruling lines + text positions → SheetJS (about 150 lines of ours) | Exact on ruled tables (3 test files, 2–50 ms); borderless tables need more work | **Move**, after testing borderless tables |
| PDF to Word | pdf2docx | **pdfjs** text → lines → paragraphs → **docx** package | Text, paragraphs, headings and bold/italic correct; images, colors, backgrounds and exact layout lost | **Move as "Basic"**, improve in steps (below) |
| YouTube downloader | yt-dlp | — | Not possible in a browser | Stays on Render |
| Chat with PDF | Gemini | — | Needs a model | Stays on Render |

With these five moved, the web app is fully static. The Render API serves only the two premium tools, and LibreOffice, pdf2docx (PyMuPDF, AGPL) and pdfplumber can be removed from the server image.

### 3.1 Spike results

The spike code is in [`spikes/`](spikes/). It was run in headless Chromium with generated test files (a Word report with header/footer, bullets, table, image and a page break; a 5-slide deck with an image, shape, table and native chart; a 60-row styled workbook with 2 sheets) plus `docs/ConvertIt-Overview.pdf`. Printing to PDF used Chromium's print engine, the same engine the user's "Save as PDF" dialog uses.

**Word to PDF (docx-preview).** [Screenshot](spikes/img/docx-preview-print.png). Conversion took about 25 ms. The PDF has selectable text, and the Georgia font came through. Two fixes were needed, and both are in the spike:
- Bullets showed as empty boxes, because Word uses private-use Symbol/Wingdings glyphs. Mapping `U+F000–F0FF` to `•` in the CSS fixes it.
- The footer spilled onto an extra blank page. Giving each page a fixed height and hiding overflow fixes it.

Known limits:
- Calibri and Cambria fall back to Times. Bundling the free metric-compatible fonts Carlito and Caladea as web fonts would keep line breaks the same as Word.
- docx-preview only breaks pages where Word saved a break marker, so files written by other tools can paginate differently.
- No table of contents, charts or SmartArt; floating images are approximate.

**PowerPoint to PDF.** The commonly used library, `pptx-preview`, [lost bullets, table styling and all chart data, and printed a Chinese placeholder title](spikes/img/pptx-preview-print.png). It is also closed source, has had no release since 2025-10, and is 392 KB gzipped. `@aiden0z/pptx-renderer` (Apache-2.0, released 2026-10) [rendered everything correctly](spikes/img/pptx-renderer.png), including the bar chart (it uses echarts). It took about 850 ms for 5 slides. Use it.

**Excel to PDF.** SheetJS Community Edition's HTML output drops all styling. [ExcelJS](spikes/img/xlsx-exceljs.png) (MIT, about 270 KB gzipped) keeps it, using about 50 lines of our own renderer. Formula cells show the value Excel saved with the file. Files saved without those values (rare from real Excel) show empty cells.

**PDF to Excel.** Read the vector lines from pdfjs's operator list, track the transform matrix, and keep only horizontal and vertical segments. Group lines that cross each other into tables, ignoring page-sized frames. Then cluster the line positions into a grid and place each text item in its cell. All 3 ruled tables came out exactly, including a table that continues over 2 pages. Pages without lines fall back to text-alignment columns, which still needs work for borderless tables. This is the same method pdfplumber uses, and its MIT code can be ported for the edge cases.

**PDF to Word.** [Source](spikes/img/pdf-to-docx-source.png) vs [result](spikes/img/pdf-to-docx-overview.png). The 7-page overview converted in 480 ms; the report converted in 113 ms. Text flow, heading sizes, paragraph grouping and bold/italic are correct. Lost: images, text colors, background shapes, and the embedded Inter font (falls back to Times). Letter-spaced caps also split into separate letters. Planned improvements, in order:
1. Images, from `paintImageXObject` in the operator list.
2. Text colors, by tracking `setFillRGBColor`.
3. Tables, reusing the PDF-to-Excel table detector.
4. Merging letter-spaced characters.
5. Detecting multiple columns.

A pdf2docx-quality layout engine is out of scope. Label the tool "editable text, basic layout".

### 3.2 Getting a PDF without the print dialog

Browsers have no API that saves HTML as a PDF file, so `print()` is the only way to get selectable text. Options for a one-click download button:
- **html2canvas + jsPDF or pdf-lib:** image-based pages. Text is not selectable and files are larger. Fine as a secondary "Download (image PDF)" button.
- **office2pdf** (Rust, typesets with Typst, Apache-2.0, v0.11.1, 2026-11): converts DOCX, XLSX and PPTX directly to a real PDF and can be compiled to WebAssembly. It is not on npm, and its WASM size is unknown. **Worth a spike**, but it needs a Rust toolchain, which isn't installed on this machine.
- **ZetaOffice / zetajs** (LibreOffice compiled to WebAssembly): the same quality as our server. Measured download is **about 262 MB** (161.7 MB wasm + 99.5 MB data, served uncompressed). It takes 10–15 s to start, uses 200–300 MB of RAM, is still in open beta, and needs COOP/COEP headers. **Rejected.**

**Recommendation:** use print() as the main "Save as PDF" (with a one-line hint about the dialog), add an image-PDF download as a fallback, and spike office2pdf later.

### 3.3 Licensing

| Package | License | Notes |
| --- | --- | --- |
| docx-preview 0.4.1 | Apache-2.0 | 49 KB gz + jszip |
| @aiden0z/pptx-renderer 1.4.0 | Apache-2.0 | about 390 KB gz with echarts; lazy-load |
| exceljs 4.4.0 | MIT | about 270 KB gz; last release 2024-12 |
| docx 9.16.2 | MIT | 78 KB gz |
| pdfjs-dist, pdf-lib, SheetJS CE, fflate | already shipped | — |
| Mediabunny 1.66.5 | MPL-2.0 | fine when used unmodified |
| @ffmpeg/core 0.12.10 | GPL-2.0+ | already shipped |
| MuPDF.js, PyMuPDF | **AGPL-3.0** | **avoid in the browser**: shipping it to visitors would require releasing the whole app under the AGPL |

The repo has no LICENSE file. That's worth fixing whatever we decide here.

## 4. Catalog: what to add

Status: **Have** = we already have it · **Add** = new tool · **Option** = add as an option/preset on an existing tool rather than a new page.
Priority: **P1** = high demand, cheap with what we ship · **P2** = useful, moderate work · **P3** = nice to have.

### PDF

| Tool | Status | Pri | How |
| --- | --- | --- | --- |
| Merge, Split, Extract, Delete, Reorder, Rotate, Page Organizer, Images to PDF | Have (PDF Editor) | — | — |
| Duplicate pages, Reverse order, Extract odd/even pages | Option | P2 | PDF Editor actions |
| Compress, Sign, Protect, Unlock, PDF to Images (JPG/PNG/WebP), PDF to Text, OCR | Have | — | — |
| Add Watermark (text/image) | Add | P1 | pdf-lib |
| Add Page Numbers | Add | P1 | pdf-lib |
| Header & Footer (file name, date, page x of y) | Add | P2 | pdf-lib, shares code with page numbers |
| Flatten PDF Form | Add | P1 | pdf-lib `form.flatten()` |
| Fill PDF Form | Add (rare elsewhere) | P2 | pdf-lib form fields + pdfjs preview |
| PDF Metadata (view/edit) + Remove PDF Metadata | Add | P1 | pdf-lib |
| Extract PDF Images | Add | P1 | we already have `pdfImages.ts` |
| Markdown to PDF | Add | P1 | marked (have) + print |
| Text to PDF | Add | P2 | pdf-lib |
| HTML to PDF | Add | P2 | sanitize + print |
| Crop PDF (with auto white-space detection) | Add | P2 | pdf-lib CropBox, pdfjs render to detect margins |
| Resize Pages (A4/Letter…), Add Margins | Add | P2 | pdf-lib embed page + scale |
| Merge Front & Back Scans | Add | P2 | pdf-lib interleave |
| N-up (pages per sheet) | Add | P2 | pdf-lib embed pages |
| Redact PDF (secure) | Add | P2 | pdfjs render → burn boxes → rebuild redacted pages as images (text on those pages is truly removed) |
| Compare PDFs | Add | P2 | pdfjs render + pixel diff, text diff |
| Change Password / Restrict Permissions | Add | P2 | qpdf-wasm (have) |
| PDF Annotator (highlight, draw, comment) | Add | P3 | pdfjs + pdf-lib annotations |
| PDF Inspector (page count, sizes, fonts, version, attachments) | Add | P3 | one tool instead of several separate inspectors |
| Booklet Maker | Add | P3 | pdf-lib imposition |
| PDF Viewer | Add | P3 | pdfjs |

Skipped: PDF Studio (we keep tools separate), PDF Screenshot (PDF to Images covers it), Add Date (Sign PDF does it), Bates Numbering (legal niche), PDF Word Counter, Presentation Mode, PDF to HTML, Size Analyzer, Color Space / Structure / Version / Font inspectors as separate tools.

### Images

| Tool | Status | Pri | How |
| --- | --- | --- | --- |
| Convert, Compress, Resize, Crop/Rotate (Image editor), HEIC, SVG to PNG, Remove background (AI), Remove metadata | Have | — | — |
| Format pages (JPG to PNG, PNG to WebP, AVIF to JPG…) | Option | P1 | SEO alias pages that open Image Converter preset to that pair |
| Batch mode for convert/compress/resize → ZIP | Option | P1 | fflate (have); multi-file queue exists |
| Image Metadata / EXIF viewer | Add | P1 | exifr (have) |
| Blur & Redact / Pixelate areas | Add | P1 | Canvas |
| Image Watermark (text/logo, batch) | Add | P1 | Canvas |
| Favicon Generator + Image to ICO | Add | P1 | Canvas + small ICO writer |
| Signature Extractor (transparent PNG) | Add | P1 | reuse `signatureCleanup.ts` from Sign PDF |
| Remove White/Solid Background | Add | P2 | Canvas threshold; complements the AI remover |
| Image Combiner / Stitch (vertical, side by side) | Add | P2 | Canvas |
| Image Splitter (grid, carousel tiles) | Add | P2 | Canvas |
| Add Border / Rounded Corners / Circle Crop | Add | P2 | Canvas (could share the Image editor engine) |
| Images to GIF / GIF Maker | Add | P2 | gifenc or ffmpeg.wasm (have) |
| Image Compare (slider / difference) | Add | P2 | Canvas |
| Color Extractor / Palette from Image | Add | P2 | Canvas quantization |
| Image to Base64 | Add | P2 | FileReader |
| Photo filters (grayscale, sepia, invert, brightness…) as one tool | Add | P3 | Canvas filters |
| Add Text / Caption to Image | Add | P3 | Canvas |
| GIF Frame Extractor | Add | P3 | gifuct-js or ffmpeg.wasm |
| App Icon Generator (iOS/Android sizes) | Add | P3 | Canvas + ZIP |
| Screenshot beautifier (background, shadow, frame) | Add | P3 | Canvas |

Skipped: 21 individual effects (halftone, solarize, emboss, edge detection, pencil sketch, film grain, duotone, posterize…), ASCII art, meme generator, device mockups, background/mesh/pattern/noise generators, placeholder images, sprite sheets, green screen, color-blindness tools, webcam photo, image viewer.

### Data

| Tool | Status | Pri | How |
| --- | --- | --- | --- |
| CSV↔JSON, Excel↔CSV, Excel↔JSON | Have | — | — |
| CSV / Excel Viewer (sort, filter, column stats) | Add | P1 | extend `DataPreviewTable` |
| JSON Formatter / Validator / Viewer (one tool) | Add | P1 | native JSON + tree view |
| YAML ⇄ JSON | Add | P1 | `yaml` package |
| XML ⇄ JSON | Add (rare elsewhere) | P2 | DOMParser |
| CSV Cleaner (trim, dedupe rows, remove empty, split/merge columns) | Add | P2 | SheetJS/PapaParse |
| CSV delimiter / TSV converter | Option | P2 | option on CSV tools |
| Merge Excel/CSV files, split sheets into files | Add (rare elsewhere) | P2 | SheetJS |
| JSON Diff | Add | P2 | in-house diff |
| CSV to SQL INSERT | Add | P3 | string build |
| JSON to TypeScript | Add | P3 | quicktype-style inference (small) |
| CSV Charts | Add | P3 | chart lib |

Skipped: statistics/percentile calculators, mock data generators, JSONPath tester, JSON flatten/unflatten/escape/sort/minify as separate tools (options on the JSON tool).

### Text

| Tool | Status | Pri | How |
| --- | --- | --- | --- |
| Markdown→HTML, HTML→Markdown | Have | — | — |
| Word & Character Counter (with reading time, sentences, paragraphs) | Add | P1 | one tool |
| Text Diff | Add | P1 | `diff` package |
| Case Converter (all cases in one tool) | Add | P1 | one tool; optional SEO aliases |
| Text Cleaner (dedupe lines, sort, trim, remove empty lines, extra spaces) | Add | P1 | one tool with toggles |
| Find & Replace (with regex) | Add | P2 | native |
| Markdown Editor with live preview | Add | P2 | marked (have) |
| Extract emails / URLs / numbers | Add | P3 | one "Extract" tool |
| Text Redactor (emails, phones, cards) | Add | P3 | regex |

Skipped: fancy, bold, italic, cursive, bubble, upside-down, strikethrough and small-caps text; lorem ipsum; separate counters; Unicode inspector; markdown TOC/link extractor/formatter; duplicate word/phrase finders.

### Media: audio and video

| Tool | Status | Pri | How |
| --- | --- | --- | --- |
| Audio Converter, Video Converter, Video to GIF, Extract Audio | Have | — | — |
| Trim Video | Add | P1 | WebCodecs (fast) → ffmpeg.wasm fallback |
| Compress Video | Add | P1 | same |
| Trim Audio (with fade) | Add | P1 | Web Audio / ffmpeg.wasm |
| Crop / Resize / Rotate-Flip Video | Add | P2 | same engine |
| Remove Audio from Video | Add | P2 | ffmpeg remux (no re-encode) |
| Change Video/Audio Speed | Add | P2 | ffmpeg |
| Audio Volume / Normalize | Add | P2 | Web Audio |
| Merge Audio files | Add | P2 | ffmpeg concat |
| Video Frame Extractor / Thumbnails grid | Add | P2 | video + Canvas |
| Screen Recorder (with mic/system audio) | Add | P2 | `getDisplayMedia` + MediaRecorder |
| Voice Recorder | Add | P3 | MediaRecorder |

Skipped: tone, noise, binaural beats, frequency sweep, DTMF, metronome, spectrogram, waveform viewer, reverse audio, pitch shifter, webcam recorder, stereo/mono, audio inspector.

### Files

| Tool | Status | Pri | How |
| --- | --- | --- | --- |
| Create ZIP | Add | P1 | fflate (have) |
| Extract / browse ZIP | Add | P1 | fflate |
| File Hash / Checksum | Add | P1 | Web Crypto |
| Encrypt / Decrypt File (password, AES-256-GCM) | Add | P2 | Web Crypto |
| File Type Detector (by content) | Add | P2 | magic bytes; also powers the universal drop |
| Batch Rename → ZIP | Add | P3 | fflate |

Skipped: hex viewer, folder overview, file size analyzer, duplicate file finder, file compare, MIME lookup.

### Developer, Security, Utilities, Design, Social, Business

Only the ones that fit a file/conversion site:

| Tool | Pri | How |
| --- | --- | --- |
| QR Code Generator (URL, Wi-Fi, vCard; PNG/SVG) | P1 | `qrcode` package |
| Base64 Encode/Decode (text and files) | P1 | native |
| QR Code Scanner (from image) | P2 | BarcodeDetector API, jsQR fallback |
| Password Generator | P2 | Web Crypto |
| URL Encode/Decode | P2 | native |
| JWT Decoder | P2 | native |
| Timestamp Converter | P2 | native |
| SVG Optimizer | P2 | svgo browser build |
| Social Image Resizer (one tool, platform presets: Instagram, X, LinkedIn, YouTube thumbnail, OG image) | P2 | Canvas |
| Color Picker / Converter | P3 | native |
| Barcode Generator | P3 | JsBarcode |
| Code / SQL / XML / HTML / CSS formatters | P3 | prettier standalone or small formatters |
| Regex Tester | P3 | native |
| UUID Generator | P3 | `crypto.randomUUID` |
| Invoice Generator (PDF) | P3 | pdf-lib; a different product area, only if wanted |

Skipped: all calculators (finance, math, health, unit, business marketing), timers, random pickers, references (HTTP status/headers, git, ASCII), playgrounds, HTTP client, network/IP tools, key and TOTP generators, JWT signer, CSS effect generators (glassmorphism, neumorphism, shadow…), font pairing, fancy social text, thread splitter, career.

### Count

| | P1 | P2 | P3 |
| --- | --- | --- | --- |
| New tools | ~26 | ~44 | ~22 |

About 90 new tools, plus options on existing tools (batch mode, format alias pages, extra PDF Editor actions).

## 5. UX and platform features to take

| Feature | Common on other sites | Us today | Plan |
| --- | --- | --- | --- |
| Drop any file on the home page | Yes (image, PDF, CSV, JSON, ZIP, text, audio, video, SVG, font) | Home drop accepts images only | P1. Detect type by extension + magic bytes, then show matching tools from the registry's `inputs`. |
| Paste (⌘V) | Yes | `usePasteFiles.ts` exists | Add to the universal drop |
| ⌘K search everywhere | Yes | `ToolSearch` + `search.ts` | P1. Turn into a command palette |
| Favorites + recent tools | Yes (IndexedDB) | No | P1. Local only |
| Recent files with thumbnails | Yes (can be turned off) | No | P3. Privacy toggle, off by default |
| Category pages with "Works with PDF/Image" filters and sorting | Yes | `CategoryChips` | P2 |
| A static page per tool (search traffic) | Yes (`/tools/<slug>/`) | SPA route `tools.$toolId` | P1. Prerender each tool route with its own title and description. This is the main growth channel for these sites. |
| "Related tools" on each tool page | Yes | No | P2. Built from the registry |
| "Local" badge on each tool | Yes | Partly | P1. Show clearly which tools never upload; mark the few that do |
| Send output to another tool | Not seen | Yes (`handoff.ts`) | Keep and expand. Our advantage |
| Offline | Claimed | PWA install exists | P2. Precache the app shell; cache big wasm files when first used |

### 5.1 Categories

Today the registry has 7 categories, with 35 tools and very uneven counts: image 8, pdf 8, documents 6, data 6, video 4, text 2, audio 1. After the P1 and P2 additions, regroup into 8 categories:

| Category | Today | After P1+P2 | What goes in |
| --- | --- | --- | --- |
| PDF | 8 | ~26 | Edit/organize, compress, sign, protect, watermark, page numbers, forms, redact, compare, crop, OCR |
| Images | 8 | ~24 | Convert, compress, resize, editor, background removal, batch, EXIF, redact, watermark, favicon, combine/split, GIF |
| Video & Audio | 5 | ~18 | Merges today's `video` and `audio`: convert, trim, compress, crop, speed, extract audio, GIF, recorders |
| Documents | 5 | 5 | Word/PowerPoint/Excel ⇄ PDF (now in the browser) |
| Data | 6 | ~13 | CSV/Excel/JSON/YAML/XML conversions, viewer, cleaner, merge sheets, JSON diff |
| Text | 2 | ~8 | Counter, diff, case, cleaner, find & replace, Markdown editor, Markdown ⇄ HTML |
| Files & Security | 0 | ~7 | ZIP create/extract, file hash, encrypt/decrypt, file type detector, password generator |
| Utilities | 0 | ~8 | QR generate/scan, Base64, URL encode, JWT decode, timestamp, social image resizer, SVG optimizer |
| ★ Premium (badge, not a category) | 2 | 2 | Chat with PDF, YouTube downloader. These are marked "uses our server" |

Rules: a tool can appear in more than one category (for example Images to PDF in both PDF and Images). Category pages get "Works with: PDF / Image / Video…" filters and sorting by Popular, A–Z and Recently used.

### 5.2 Home page

Today the home page only edits photos: the hero says "Edit photos without uploading them", the drop zone accepts only images, and any other file sends the user to the tools list. The proposed layout, top to bottom:

1. **Hero + universal drop.** Use a general headline, for example "Convert, edit and secure any file, right in your browser". Drop, choose or paste (⌘V) any file. A ⌘K search box sits in the same block.
2. **"What do you want to do with this file?"** After a drop, show the detected type (by extension and magic bytes), the file name and size, and a ranked grid of matching tools from the registry's `inputs`. The best-ranked tool is a large primary button. For example:
   - **PDF:** Compress, Edit & organize, Sign, To Word, To images, Protect.
   - **Image:** Compress, Resize, Convert, Remove background, Edit, To PDF.
   - **Video:** Compress, Trim, To GIF, Extract audio.
   - **Several files:** Merge to PDF, ZIP them, Batch convert.

   The file is handed over with the existing `handoff.ts`, so the user doesn't pick it again.
3. **Your tools.** Favorites (★ on any tool) and recently used tools, stored only in this browser. Hidden until there is something to show.
4. **Popular tools.** The existing `PopularToolsStrip`, re-ranked across all categories, not only images.
5. **Browse by category.** 8 tiles with tool counts and 3 example tools each.
6. **Premium strip.** Chat with PDF and the YouTube downloader, with a clear "uses our server" note.
7. **Privacy band.** Keep the current callout. Add the count of tools that run on-device ("N of M tools never upload your file").

**Mockups:** [`design/convertit_home_v2/`](../../design/convertit_home_v2/) has the home page in three states: open `code.html?state=empty`, `?state=pdf` or `?state=multi`, and add `&theme=dark` for dark mode. [`design/convertit_all_tools_v2/`](../../design/convertit_all_tools_v2/) has the category page. Both use the existing tokens (stone neutrals, indigo accent, Inter, 1px borders, 12/10/6 px radii) and keep the current minimal look: no sponsor slots, stat counters or sidebars.

The photo-editor quick starts (Passport photo, Crop, Resize, Reduce to KB) move to the result for an image drop and to the Images category page, so we keep them without the home page being photo-only.

## 6. Hosting

- **The static web app:** works on either Vercel or Cloudflare Pages.
- **Cloudflare Pages limits:** 25 MiB per file (confirmed in Cloudflare's docs), and 20,000 files on the free plan. So the 32 MB `ffmpeg-core.wasm` can't be hosted there. Load it from jsDelivr at a pinned version, or from R2. Mediabunny would make ffmpeg a rare fallback anyway.
- **Vercel:** no per-file cap is documented.
- **Cross-origin isolation:** multi-threaded ffmpeg needs COOP/COEP headers. Scope them to the media tool routes only, using `_headers` on Cloudflare or `vercel.json` on Vercel, so the rest of the site isn't affected.
- **Per-tool pages for search:** the least invasive option is a post-build script that copies `dist/index.html` to `dist/tools/<id>/index.html` with that tool's title, description, canonical and Open Graph tags, generated from the tool registry. It's about 50 lines and needs no framework change. TanStack Start's prerender would mean migrating to Start.
- **Render:** keeps only the two premium tools. Its Docker image gets much smaller once LibreOffice is removed.

## 7. Library shortlist for new tools

| Need | Package | License | Size (gz) |
| --- | --- | --- | --- |
| QR code | qrcode 1.5.4 | MIT | 9 KB |
| QR/barcode scan | native BarcodeDetector, else barcode-detector 3.2.5 (ZXing wasm, lazy) | MIT | 15 KB + wasm |
| Barcodes | jsbarcode 3.12.3 | MIT | 11 KB |
| GIF encode | gifenc 1.0.3 | MIT | about 4 KB |
| YAML | yaml 2.9.1 | ISC | 31 KB |
| Text diff | diff 9.0.0 | BSD-3 | 8 KB |
| SVG optimize | svgo 4.1.0 (`svgo/browser`, lazy) | MIT | 193 KB |
| ZIP | fflate (already shipped) | MIT | 12 KB |

The native BarcodeDetector exists in Chrome on Android, ChromeOS and macOS, and in Safari 17+. It is missing in Firefox and in Chrome on Windows/Linux, hence the polyfill.

## 8. Suggested order

1. **Platform:** universal drop, ⌘K palette, favorites/recent, per-tool static pages, "Local" badges, and a simple-tool template (input → options → output) so each tool is a small file loaded only when opened.
2. **Server tools to browser:**
   - Word to PDF (docx-preview, with the two fixes and Carlito/Caladea fonts).
   - PowerPoint to PDF (pptx-renderer).
   - Excel to PDF (ExcelJS renderer).
   - PDF to Excel (pdfjs lattice detector).
   - PDF to Word "Basic" (pdfjs + docx).
   - Then remove LibreOffice, pdf2docx and pdfplumber from the API.
3. **Media engine:** Mediabunny with an ffmpeg.wasm fallback. Then Trim/Compress Video and Trim Audio.
4. **P1 tools:** PDF (watermark, page numbers, flatten, metadata, extract images, Markdown to PDF), Images (batch + ZIP, EXIF, redact, watermark, favicon, signature extractor), Data (viewer, JSON, YAML), Text (counter, diff, case, cleaner), Files (ZIP, hash), QR, Base64.
5. **P2, then P3**, in batches by category.
6. **Hosting:** move the static site to Cloudflare Pages if wanted (ffmpeg from a CDN); keep Render for the two premium tools.

## 9. Open questions

- **Print dialog:** is the print-dialog step acceptable for Word/PowerPoint/Excel to PDF, with an image-PDF download as the fallback? The alternative is waiting for an office2pdf spike.
- **PDF to Word:** is "Basic" quality acceptable as a free tool? The server pdf2docx path is the one that brings in AGPL PyMuPDF.
- **SEO alias pages:** do we want them (for example "PNG to WebP" opening the converter preset)? This is how the big sites reach hundreds of tools. It matters for search traffic, not for features.
- **License:** which license should the repo use?
