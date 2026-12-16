# Third-Party Dependencies and Licenses

This document tracks all third-party libraries, tools, and dependencies used across ConvertIt, along with their versions and licenses.

---

## 1. Frontend (`apps/web`)

### Runtime Dependencies

| Package | Version | License | Purpose |
|---|---|---|---|
| `react` | `^19.0.0` | MIT | UI library core |
| `react-dom` | `^19.0.0` | MIT | React DOM renderer |
| `@tanstack/react-router` | `^1.114.0` | MIT | File-based client-side routing |
| `@tanstack/react-query` | `^5.66.0` | MIT | Asynchronous server state and data fetching |
| `zustand` | `^5.0.3` | MIT | Lightweight client-side state management |
| `lucide-react` | `^0.475.0` | ISC | Monoline iconography |
| `@fontsource/inter` | `^5.1.0` | OFL-1.1 | Self-hosted Inter font families (400, 500, 600) |
| `@fontsource/jetbrains-mono` | `^5.1.0` | OFL-1.1 | Self-hosted JetBrains Mono font family (400, 500) |
| `clsx` | `^2.1.1` | MIT | Utility for constructing conditional class names |
| `tailwind-merge` | `^3.0.1` | MIT | Utility to safely merge Tailwind CSS classes |
| `class-variance-authority` | `^0.7.1` | Apache-2.0 | Type-safe component variant styling |
| `@radix-ui/react-slot` | `^1.1.2` | MIT | Polymorphic component primitive (`asChild`) |
| `@radix-ui/react-dialog` | `^1.1.6` | MIT | Accessible modal dialog primitives |
| `@radix-ui/react-dropdown-menu` | `^2.1.6` | MIT | Accessible menu and popover primitives |
| `@radix-ui/react-tooltip` | `^1.1.8` | MIT | Accessible tooltip primitives |
| `docx-preview` | `0.4.1` | Apache-2.0 | Word (.docx) layout for Word to PDF |
| `@aiden0z/pptx-renderer` | `1.4.0` | Apache-2.0 | PowerPoint (.pptx) slide rendering for PowerPoint to PDF |
| `exceljs` | `4.4.0` | MIT | Excel cell styles, merges and print titles for Excel to PDF |
| `docx` | `9.15.4` | MIT | Writing .docx files for PDF to Word |
| `modern-screenshot` | `4.7.0` | MIT | Drawing laid-out document pages to images for the Office to PDF tools |
| `pdf-lib` | `^1.17.1` | MIT | PDF manipulation (merge, split, rotate, remove, bundle) |
| `pdfjs-dist` | `^6.5.438` | Apache-2.0 | PDF rendering to images and raw text extraction |
| `@huggingface/transformers` | `^4.3.2` | Apache-2.0 | Local tokenizer and embedding pipeline |
| Xenova/all-MiniLM-L6-v2 | `751bff3` | Apache-2.0 | Self-hosted quantized ONNX weights for document retrieval. [Model card](https://huggingface.co/Xenova/all-MiniLM-L6-v2) |
| Xenova/whisper-tiny | `5332fcc` | Apache-2.0 | Self-hosted quantized ONNX speech-recognition model (about 41 MB) for Transcribe Audio & Video, run with `@huggingface/transformers`. [Model card](https://huggingface.co/Xenova/whisper-tiny) |
| `xlsx` (SheetJS CDN build) | `0.20.3` | Apache-2.0 | Tabular data conversions (Excel, CSV, JSON) |
| `fflate` | `^0.8.3` | MIT | ZIP reading and writing (Download all, Create/Extract ZIP, EPUB files) |
| `yaml` | `^2.9.1` | ISC | YAML ⇄ JSON tool |
| `diff` | `^9.0.0` | BSD-3-Clause | Text Diff tool |
| `qrcode` | `^1.5.4` | MIT | QR Code Generator (PNG and SVG) |
| `jsbarcode` | `3.12.3` | MIT | Barcode Generator (Code 128, EAN, UPC, Code 39, ITF-14, Codabar; PNG and SVG) |
| `jsqr` | `^1.4.0` | Apache-2.0 | QR Code Scanner, where the browser has no BarcodeDetector (Firefox, Safari, desktop Linux) |
| `@scure/bip39` | `^2.5.0` | MIT | The 2,048-word BIP-39 English wordlist for passphrases in the Password Generator |
| `marked` | `^18.2.1` | MIT | Markdown parsing for Markdown to HTML, PDF and EPUB |
| `turndown` | `^7.2.5` | MIT | HTML to Markdown, and EPUB chapters to Markdown |
| `heic2any` | `^0.0.4` | MIT | Apple HEIC/HEIF to JPEG/PNG decoding |
| `mediabunny` | `1.66.5` | MPL-2.0 | Audio and video conversion with the browser's WebCodecs encoders |
| `@mediabunny/mp3-encoder` | `1.66.5` | MPL-2.0 (package), LGPL-2.0 (LAME) | MP3 encoding, which no browser has; loaded only for MP3 |
| `@mediabunny/flac-encoder` | `1.66.5` | MPL-2.0 (package), BSD-3-Clause (libFLAC) | FLAC encoding where the browser has none |
| `@mediabunny/aac-encoder` | `1.66.5` | MPL-2.0 (package), LGPL-2.1-or-later (FFmpeg AAC) | AAC encoding where the browser has none (Firefox) |
| `gifenc` | `1.0.3` | MIT | GIF palettes and encoding for Video to GIF and GIF Maker |
| `svgo` | `4.1.0` | MIT | SVG Optimizer (its self-contained browser build, `svgo/browser`) |
| `@jsquash/avif` | `2.1.1` | Apache-2.0 (package), BSD-2-Clause (libavif 1.0.1, libaom, dav1d; AOM patent licence) | AVIF output in the Image Converter, and AVIF input where the browser can't open it; runs in a Web Worker |
| `wasm-feature-detect` | `1.10.1` | Apache-2.0 | Used by `@jsquash/avif` to pick its single- or multi-threaded build |
| `utif2` | `4.1.0` | MIT | TIFF input in the Image Converter, and multi-page TIFF in the PDF Editor (decoded in a Web Worker) (Photopea's UTIF.js) |
| `pako` | `1.0.11` | MIT AND Zlib | Deflate for `utif2` (compressed TIFFs) |
| `@ffmpeg/ffmpeg` | `^0.12.15` | MIT | WebAssembly FFmpeg runner, now only a fallback for what WebCodecs can't do |
| `@ffmpeg/util` | `^0.12.2` | MIT | FFmpeg utilities for file fetching and memory management |
| `@ffmpeg/core` | `^0.12.10` | GPL-2.0-or-later | Single-threaded FFmpeg WebAssembly core binary |
| `tesseract.js` (+ `tesseract.js-core`) | `7.0.0` | Apache-2.0 | OCR PDF: text recognition in a Web Worker |
| `@tesseract.js-data/eng` | `1.0.0` | MIT (package), Apache-2.0 (tessdata_best `eng.traineddata`) | English recognition data, self-hosted |
| `@neslinesli93/qpdf-wasm` | `0.3.1` | ISC (package), Apache-2.0 (qpdf 12) | Protect / Unlock PDF (AES-256 encryption), Repair PDF |
| `pptxgenjs` | `4.0.1` | MIT (its `jszip` 3.10: MIT or GPL-3.0, used under MIT; `image-size` pinned to 2.x by an `overrides` entry for a security fix and not used by the browser build) | PDF to PowerPoint and Word to PowerPoint: writes the .pptx, loaded only on those tools. Also a dependency of `doc-to-slides` |
| `mammoth` | `1.13.1` | BSD-2-Clause (its `jszip`: MIT or GPL-3.0, used under MIT) | Word to PowerPoint (through `doc-to-slides`): reads the .docx as headings, paragraphs, lists, tables and pictures, loaded only on that tool |
| `doc-to-slides` | `0.1.0` | MIT (our own package, https://github.com/Joel-Joseph-George/doc-to-slides) | Word to PowerPoint: picks each section's key points and writes the .pptx. Brings in `mammoth` and `pptxgenjs` above, and `linkedom` (ISC), which is used only in Node and never loaded by the web app |
| `exifr` | `7.1.3` | MIT | Reads EXIF/GPS for the metadata preview |
| `@fontsource/dancing-script` | `5.3.0` | OFL-1.1 | Handwriting font for typed signatures |
| `@fontsource/carlito` | `5.3.0` | OFL-1.1 | Free font with Calibri's character widths, for Office to PDF |
| `@fontsource/caladea` | `5.3.0` | OFL-1.1 | Free font with Cambria's character widths, for Office to PDF |
| onnx-community/ormbg-ONNX | `034e2d8` | Apache-2.0 | Self-hosted background removal ONNX model (ISNet trained on people) for Remove background and passport backgrounds. [Model card](https://huggingface.co/onnx-community/ormbg-ONNX) |

### Development Dependencies

| Package | Version | License | Purpose |
|---|---|---|---|
| `vite` | `^7.3.8` | MIT | Frontend build tool and development server |
| `@vitejs/plugin-react` | `^4.3.4` | MIT | Vite plugin for React and Fast Refresh |
| `@tanstack/router-plugin` | `^1.114.0` | MIT | Vite code generator plugin for TanStack Router |
| `typescript` | `^5.7.3` | Apache-2.0 | Static type checker |
| `tailwindcss` | `^3.4.17` | MIT | Utility-first CSS framework |
| `postcss` | `^8.5.2` | MIT | CSS transformations tool |
| `autoprefixer` | `^10.4.20` | MIT | PostCSS vendor prefixing |
| `tailwindcss-animate` | `^1.0.7` | MIT | Tailwind CSS animation utilities |
| `eslint` | `^9.20.1` | MIT | JavaScript and TypeScript linter |
| `typescript-eslint` | `^8.24.0` | MIT | Tooling for ESLint with TypeScript |
| `eslint-plugin-react-hooks` | `^5.1.0` | MIT | React hooks linting rules |
| `eslint-plugin-react-refresh` | `^0.5.8` | MIT | Fast refresh linting rules |
| `prettier` | `^3.5.0` | MIT | Opinionated code formatter |
| `vitest` | `^5.1.2` | MIT | Unit and component testing framework |
| `@testing-library/react` | `^16.2.0` | MIT | React component testing utilities |
| `@testing-library/jest-dom` | `^6.6.3` | MIT | Custom DOM element matchers for Vitest |
| `jsdom` | `^31.0.1` | MIT | Pure JavaScript DOM implementation for testing |
| `@playwright/test` | `^1.65.1` | Apache-2.0 | End-to-end browser tests |
| `@axe-core/playwright` | `^4.14.1` | MPL-2.0 | Accessibility (axe) scans in the end-to-end tests |
| `@types/turndown` | `^5.0.6` | MIT | TypeScript type definitions for Turndown |

---

## 2. Backend (`apps/api`)

### Runtime Dependencies

| Package | Version | License | Purpose |
|---|---|---|---|
| `fastapi` | `>=0.115.0` | MIT | Modern, high-performance web framework |
| `uvicorn` | `>=0.34.0` | BSD-3-Clause | ASGI web server implementation |
| `pydantic` | `>=2.10.0` | MIT | Data validation and settings management |
| `pydantic-settings` | `>=2.7.0` | MIT | Settings configuration from environment variables |
| `structlog` | `>=25.1.0` | Apache-2.0 / MIT | Structured JSON logging |
| `psutil` | `>=6.1.1` | BSD-3-Clause | Process and system monitoring (RAM guard) |
| `filetype` | `>=1.2.0` | MIT | File type identification via magic numbers |
| `httpx` | `>=0.28.1` | BSD-3-Clause | HTTP client for asynchronous requests |
| `openai` | `>=3,<4` | Apache-2.0 | Async streaming client for Gemini's compatible endpoint (built on `httpx2`) |
| `python-multipart` | `>=0.0.20` | Apache-2.0 | Multipart form-data streaming parsing for FastAPI |
| `redis` | `>=5.0.0` | MIT | Async Redis client for state and queues |
| `yt-dlp[default]` | `==2026.10.26` | Unlicense | YouTube metadata extraction and video/audio download (pinned; bumped by `scripts/bump_ytdlp.sh`) |

### Development Dependencies

| Package | Version | License | Purpose |
|---|---|---|---|
| `pytest` | `>=8.3.4` | MIT | Python testing framework |
| `pytest-asyncio` | `>=0.25.3` | Apache-2.0 | Asyncio support for pytest |
| `fakeredis` | `>=2.27.0` | BSD-3-Clause | In-memory Redis simulation for tests |
| `ruff` | `>=0.9.6` | MIT / Apache-2.0 | Extremely fast Python linter and formatter |
| `mypy` | `>=1.15.0` | MIT | Strict static type checker for Python |
| `types-psutil` | `>=6.1.0` | Apache-2.0 | Type stubs for psutil |
