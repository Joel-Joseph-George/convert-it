# Troubleshooting

## Chat with PDF

| Message | What to do |
|---|---|
| *Could not run the local embedding model (…)* | The page already retries once with a fresh model download. If it still fails, press **Clear stored data** (it also clears the cached model) and try again. |
| *Invalid Gemini API Key* | Create a new key in [Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY` on the server. Gemini reports bad keys as HTTP 400, which the API maps to this message. |
| *Gemini Model Not Found* | `GEMINI_MODEL` names a model Google doesn't offer. Use a current model ID. |
| *Gemini Unavailable Here* | Google doesn't serve Gemini from the server's region. |
| *Gemini Rejected the Request* | The server log line `chat_provider_error` contains Google's exact message. |
| *Gemini Quota Exhausted* / *Rate Limit Reached* | The key hit its free-tier limit. Wait, or use another key. |

Password-protected PDFs need an unlocked copy. Scanned (image-only) PDFs need OCR first.

## YouTube downloader

YouTube changes often. If downloads fail with `UPSTREAM_BLOCKED`, see the hosting notes in [apps/api/README.md](../apps/api/README.md), and keep yt-dlp current (see [Development](DEVELOPMENT.md#youtube-operations-and-smoke-test)).

## Old `.doc` and `.ppt` files

These are the only Office files converted on the server, with LibreOffice. If the image was built without it, the app says they can't be converted; see [Docker deployment](DEVELOPMENT.md#docker-deployment).
