import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { configureLocalOnnx } from '@/lib/onnxEnv';

/**
 * Whisper tiny (multilingual, 8-bit) in a worker, loaded from this site's
 * own /vendor folder: no audio or text leaves the device. The main thread
 * sends 16 kHz mono windows one at a time; each reply carries that window's
 * segments with times already shifted to the whole file.
 */

export type Work =
  { type: 'load' } | { type: 'window'; audio: Float32Array; start: number; language: string; translate: boolean };
export type Reply =
  | { type: 'progress'; message: string; fraction?: number }
  | { type: 'ready' }
  | { type: 'segments'; segments: { start: number; end: number; text: string }[] }
  | { type: 'error'; message: string };

const MODEL = 'Xenova/whisper-tiny';
const CACHE_KEY = 'convertit-whisper-model';
let engine: Promise<AutomaticSpeechRecognitionPipeline> | undefined;

const post = (reply: Reply): void => postMessage(reply);

async function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  const { env, pipeline } = await import('@huggingface/transformers');
  configureLocalOnnx(env, __VENDOR__.whisperModels, CACHE_KEY);
  const files = new Map<string, number>();
  const create = () =>
    pipeline('automatic-speech-recognition', MODEL, {
      // WASM: 8-bit Whisper is not reliable on WebGPU, and tiny is quick enough on the CPU.
      device: 'wasm',
      dtype: 'q8',
      progress_callback(event) {
        if (event.status === 'progress' && event.total) {
          files.set(event.file, event.loaded / event.total);
          const fraction = [...files.values()].reduce((a, b) => a + b, 0) / Math.max(files.size, 2);
          post({ type: 'progress', message: 'Loading the speech model…', fraction });
        }
      },
    }) as Promise<AutomaticSpeechRecognitionPipeline>;
  try {
    return await create();
  } catch (error) {
    // A broken earlier download stays in the cache and fails every time: drop it and retry once.
    console.warn('Whisper failed to load; retrying without the cache.', error);
    if (typeof caches !== 'undefined') await caches.delete(CACHE_KEY).catch(() => false);
    env.useBrowserCache = false;
    return create();
  }
}

function describe(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

interface Chunk {
  timestamp: [number, number | null];
  text: string;
}

self.onmessage = async ({ data }: MessageEvent<Work>) => {
  try {
    engine ??= load();
    const model = await engine;
    if (data.type === 'load') {
      post({ type: 'ready' });
      return;
    }
    const length = data.audio.length / 16000;
    const result = (await model(data.audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      ...(data.language ? { language: data.language } : {}),
      task: data.translate ? 'translate' : 'transcribe',
    })) as { text: string; chunks?: Chunk[] };
    const chunks = result.chunks?.length
      ? result.chunks
      : [{ timestamp: [0, length] as [number, number], text: result.text }];
    post({
      type: 'segments',
      segments: chunks.map((c) => ({
        start: data.start + Math.min(c.timestamp[0], length),
        end: data.start + Math.min(c.timestamp[1] ?? length, length),
        text: c.text.trim(),
      })),
    });
  } catch (error) {
    engine = undefined;
    post({
      type: 'error',
      message: `The speech model could not run (${describe(error)}). Reload the page and try again; if it keeps failing, clear this site's data in your browser settings so the model downloads again.`,
    });
  }
};
