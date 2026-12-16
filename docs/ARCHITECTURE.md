# Architecture

How ConvertIt is built. For what it does, see the [README](../README.md); to run it locally, see [Development](DEVELOPMENT.md).

## Overview

ConvertIt is an npm workspace with two apps and a package:

- **`apps/web`:** the React 19 + TypeScript + Vite app. Every tool is an entry in the tool registry; its engine or page is loaded only when the tool is used. All conversions run here except the two server tools and old `.doc`/`.ppt` files.
- **`packages/doc-to-slides`:** turns a Word file into an editable slide outline (one slide per section, key points picked by TextRank, the other sentences kept as suggestions) and writes it as a `.pptx`. Plain TypeScript with no AI and no network; works in the browser and in Node, with a `doc-to-slides` command. It is built to `dist/` for npm, but the web app (Vite, Vitest and `tsc`) uses its TypeScript source through a `source` export condition, so nothing needs building first. Its own tests run in plain Node in CI. Written to move to its own repository and npm.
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

## Tech stack

| Area | What we use |
|---|---|
| App | React 19, TypeScript (strict), Vite 7, Tailwind CSS, TanStack Router, Zustand |
| Media | Mediabunny (WebCodecs), ffmpeg.wasm as the fallback, gifenc |
| PDF | pdf-lib, pdfjs-dist, qpdf (WASM), tesseract.js, pptxgenjs |
| Office and data | docx-preview, pptx-renderer, ExcelJS, docx, SheetJS, yaml |
| Images and AI on the device | Canvas, heic2any, @jsquash/avif, ORMBG and MiniLM through onnxruntime-web, Whisper tiny |
| Backend | Python 3.12, FastAPI, yt-dlp, ffmpeg, headless LibreOffice (old `.doc`/`.ppt` only), optional Redis |
| Tests | Vitest, Playwright (desktop, Pixel 7, axe, keyboard, 10 screen sizes), pytest, ruff, mypy |

Every library, with its version and licence, is in [THIRD_PARTY.md](THIRD_PARTY.md).

## Chat with PDF

1. **On your device:** PDF.js extracts the text. A browser worker splits it into page-numbered excerpts and embeds them with a quantized MiniLM model, served from this site. Excerpts and vectors are cached in IndexedDB, so reopening the same PDF is instant.
2. **Search:** each question is matched against the excerpts using embedding similarity plus exact keyword matches. The top five excerpts are selected.
3. **Answer:** the API forwards only the question, those excerpts and up to six recent messages to Gemini (`gemini-3.1-flash-lite` by default) and streams the answer back. ConvertIt does not log or store this content.

On the free tier, Google may use requests and responses to improve its products. See [Gemini API pricing and data use](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite).

## Adding a tool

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
