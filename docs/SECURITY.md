# Security and hosting

How ConvertIt protects visitors and their files, what was checked before 1.0 (#118), and where the site is hosted.

## What we protect

Almost every tool runs in the browser: the file is read, converted and saved on the visitor's device and never sent anywhere. Only **Chat with PDF** (short text excerpts, not the PDF) and the **YouTube downloader** (a link) use the server. So the main risks are:

1. A page or a third-party script sending a visitor's files somewhere they didn't choose.
2. Someone abusing the free server (Gemini quota, Render CPU and bandwidth).
3. A crafted file (PDF, TIFF, HEIC, ZIP, subtitles) freezing or crashing the tab.

## Web: security headers

Set in `apps/web/vercel.json` for every page and asset. The dev server (`npm run dev`) and `vite preview` read the same file (`siteHeaders()` in `vite.config.ts`), so every local and CI browser test runs under the real policy.

| Header | Value and why |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'`; scripts, styles, fonts, images and media only from the site itself, plus `blob:`/`data:` for files the visitor opened. **`connect-src` allows only the site and the API (`https://convert-it-us.onrender.com`)**, so even a compromised script could not upload a file elsewhere. `frame-src 'none'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `upgrade-insecure-requests`. |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Camera, microphone, screen capture, clipboard and fullscreen for the site only (Scan to PDF, QR scanner, Screen Recorder, copy buttons); geolocation, payment, USB, serial, Bluetooth, HID, MIDI and motion sensors off. |
| `X-Frame-Options` | `DENY` (older browsers; `frame-ancestors` covers the rest) |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Strict-Transport-Security` | Sent by Vercel (`max-age=63072000`). |

**Why `script-src` has `'unsafe-eval'` and `'wasm-unsafe-eval'`:** the HEIC decoder (`heic2any`) and the background remover (onnxruntime inside `@huggingface/transformers`) are Emscripten builds whose bindings create functions with `new Function`. Without it, HEIC photos and background removal fail (found by running the whole Playwright suite under the policy). The policy still allows scripts only from the site itself, and `connect-src` still stops files from leaving.

`'unsafe-inline'` is allowed for styles only (React style props and Radix). The dev server also allows inline scripts (Vite's React refresh) and `localhost:8000`; production does not.

## Server (`apps/api`)

| Check | Result |
| --- | --- |
| CORS | `ALLOWED_ORIGINS` is set on Render. Checked live on 2026-12-15: `https://convert-it.site` and `https://www.convert-it.site` are allowed; any other origin gets `400`. Production refuses to start with an empty list or `*`. |
| Rate limits | 60 requests a minute per IP, 20 job starts per 10 minutes, 2 active jobs per IP, a queue cap and a free-disk check (`app/core/admission.py`). Chat goes through the same admission check. The client IP comes from the right `X-Forwarded-For` hop on Render (#10). |
| Access code | Optional (`ACCESS_CODE`). Compared with `secrets.compare_digest`; download links are signed with HMAC-SHA256 and expire. Job-status reads are rate-limited when the caller has no code, so the code can't be guessed through them (#41). Chat with PDF is open by design and bounded by the rate limits and the Gemini key's own quota. |
| Upload and input limits | 25 MB uploads (`MAX_UPLOAD_MB`); chat requests are strict Pydantic models (question 2,000 characters, at most 8 excerpts of 1,500, 6 history turns); YouTube URLs 2,048 characters; file names sanitised. |
| Error messages | Unhandled errors return a generic `INTERNAL` message with a request id; details stay in the server log. yt-dlp messages are redacted before they reach the visitor. |
| Secrets | `git log --all -p` scanned on 2026-12-15 for AWS, OpenAI/Anthropic, GitHub, Google, Slack, Groq and Hugging Face key patterns and private keys: none. The only env file ever committed is `.env.example`, with placeholders. Keys live in Render's and Vercel's settings. |

## Files from the visitor

Every engine checks size and image dimensions before decoding (`engines/image/limits.ts` reads PNG, JPEG, WebP, GIF, BMP, TIFF, HEIC and AVIF headers). Slow or unbounded parsers (TIFF, regular expressions in Find & Replace) run in workers with a time limit. ZIP, TAR and GZ archives stop at 1 GB unpacked, and at most 200 files are offered for download. ffmpeg arguments are arrays, never shell strings, and file names inside ffmpeg's file system are fixed.

## Dependencies

Dependabot opens weekly update PRs for npm, pip and GitHub Actions, and waits 5 days after a release (14 for a major version) before proposing it (`.github/dependabot.yml`), so a compromised release has time to be caught. CI runs `npm audit --audit-level=high --omit=dev`.

## Hosting

- **Web:** Vercel Hobby (free). The limit that matters is **100 GB of bandwidth a month**. Most of it is the WebAssembly and model files under `/vendor` (ffmpeg, Tesseract, Whisper, background removal), which browsers cache for a year after the first visit. If usage passes about **50 GB a month**, move `/vendor` to Cloudflare R2 (free egress) and point `vendorPaths` at it. Cloudflare Pages can't host the whole site, because it caps files at 25 MiB and some `/vendor` files are larger.
- **API:** Render free web service (`https://convert-it-us.onrender.com`). It sleeps when idle, so the first Chat with PDF or YouTube request after a while takes up to a minute; the app says so.
- **Domain:** `https://convert-it.site`. Canonical links, Open Graph tags, `sitemap.xml` and `robots.txt` use it, and CI fails if a built page still names `vercel.app`.
