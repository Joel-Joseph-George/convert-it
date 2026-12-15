# Development

How to run, test and deploy ConvertIt. For how it is built, see [Architecture](ARCHITECTURE.md).

## Quickstart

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

See [Chat with PDF](ARCHITECTURE.md#chat-with-pdf) for how it works. `npm run dev` and `npm run build` fetch the pinned MiniLM model (`public/vendor/models/`) and the background-removal model (`public/vendor/bg-models/`) on first run (`npm run chat-assets -w web` does the same on its own, skipping files already present). The built site serves the model and WASM files from its own origin.

## Docker deployment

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

## Testing and verification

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

CI runs all of these on every pull request; the end-to-end tests are split over four machines.

## YouTube operations and smoke test

YouTube frequently updates player configurations. Keep the installation fresh using the provided scripts:

```bash
# Verify YouTube extraction on candidate server IP
python scripts/youtube_smoke_test.py

# Bump yt-dlp to latest stable release
./scripts/bump_ytdlp.sh
```

## Demo clips and posters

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
| `docs/media/*.gif` | The loops in the README (800 px wide, a few hundred KB each) |
| `docs/media/clips/*.mp4` | The same clips as MP4 for the web and the portfolio |
| [`docs/media/poster-16x9.png`](media/poster-16x9.png) | 1920 × 1080 poster (at the top of the README, under the title) |
| [`docs/media/poster-9x16.png`](media/poster-9x16.png) | 1080 × 1920 poster for stories (laptop and phone, like the 16:9 one) |
| [`docs/media/promo-16x9.mp4`](media/promo-16x9.mp4) | About 30 s: title, merge PDFs, extend a photo, the command palette, end card |
| [`docs/media/promo-9x16.mp4`](media/promo-9x16.mp4) | About 17 s for stories: title, the app on a phone, end card |

The posters and the share image state no tool count, so they never go out of date: they say what ConvertIt does (everyday PDF, photo, video and document tools, all in the browser, nothing uploaded).
