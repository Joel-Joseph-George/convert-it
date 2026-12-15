import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { BrowserEngine, ConvertContext, ConvertResult, EngineError } from './types';

// One shared FFmpeg worker (~31 MB). `loadPromise` memoises loading so concurrent
// callers share it; it is cleared on failure or termination so the next job reloads.
let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;
// Progress goes to whichever job currently owns the instance (see runExclusive).
let progressHandler: ((pct: number) => void) | null = null;
// Jobs run one at a time on the single worker so progress and files don't mix.
let jobChain: Promise<unknown> = Promise.resolve();

function getFFmpeg(): Promise<FFmpeg> {
  if (loadPromise) return loadPromise;

  const instance = new FFmpeg();
  instance.on('progress', ({ progress }) => {
    // FFmpeg progress is 0..1
    const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
    progressHandler?.(pct);
  });

  const promise = (async (): Promise<FFmpeg> => {
    try {
      // Load single-threaded core from local public vendor assets (zero CDN requests)
      // Blob URLs let the worker import the core in both the Vite dev server and production
      // (dev refuses to serve /public files as JS modules).
      await instance.load({
        coreURL: await toBlobURL(`${__VENDOR__.ffmpeg}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${__VENDOR__.ffmpeg}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      ffmpegInstance = instance;
      return instance;
    } catch (err) {
      instance.terminate();
      throw new EngineError(
        'CONVERSION_FAILED',
        `Failed to initialize WebAssembly FFmpeg core: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  })();
  loadPromise = promise;
  // A failed load must not be cached: the next job tries again with a fresh worker.
  promise.catch(() => {
    if (loadPromise === promise) loadPromise = null;
  });
  return promise;
}

/** Stop any running transcode and drop the worker; the next job loads a fresh one. */
function terminateFFmpeg(): void {
  const instance = ffmpegInstance;
  ffmpegInstance = null;
  loadPromise = null;
  progressHandler = null;
  instance?.terminate();
}

function cancelledError(): EngineError {
  return new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
}

/**
 * Run a job with exclusive use of the shared FFmpeg worker. Progress is routed to this
 * job's ctx, and aborting the signal terminates the worker so the transcode really stops.
 */
async function runExclusive<T>(ctx: ConvertContext, job: (ffmpeg: FFmpeg) => Promise<T>): Promise<T> {
  const previous = jobChain;
  let release!: () => void;
  jobChain = new Promise<void>((resolve) => {
    release = resolve;
  });

  try {
    await previous.catch(() => {});
    if (ctx.signal?.aborted) throw cancelledError();

    const ffmpeg = await getFFmpeg();
    if (ctx.signal?.aborted) throw cancelledError();

    const onAbort = (): void => terminateFFmpeg();
    ctx.signal?.addEventListener('abort', onAbort, { once: true });
    progressHandler = ctx.onProgress;
    try {
      return await job(ffmpeg);
    } catch (err) {
      if (ctx.signal?.aborted) throw cancelledError();
      throw err;
    } finally {
      ctx.signal?.removeEventListener('abort', onAbort);
      if (progressHandler === ctx.onProgress) progressHandler = null;
    }
  } finally {
    release();
  }
}

let fileCounter = 0;
function uniqueName(prefix: string, ext: string): string {
  fileCounter += 1;
  return `${prefix}_${Date.now()}_${fileCounter}.${ext}`;
}

/**
 * Run ffmpeg.wasm on one file with custom arguments (trim, compress, ...),
 * sharing the worker, progress and cancel handling of the engines below.
 * `args` gets the input and output names inside ffmpeg's file system.
 */
export async function runFfmpegOnFile(
  file: File,
  outputExt: string,
  args: (input: string, output: string) => string[],
  ctx: ConvertContext
): Promise<Uint8Array> {
  return runExclusive(ctx, async (ffmpeg) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || 'tmp';
    const inputName = uniqueName('job_input', ext);
    const outputName = uniqueName('job_output', outputExt);
    try {
      await ffmpeg.writeFile(inputName, await fetchFile(file));
      const code = await ffmpeg.exec(args(inputName, outputName));
      if (code !== 0) throw new EngineError('CONVERSION_FAILED', `FFmpeg exited with code ${code}`);
      return (await ffmpeg.readFile(outputName)) as Uint8Array;
    } finally {
      await ffmpeg.deleteFile(inputName).catch(() => {});
      await ffmpeg.deleteFile(outputName).catch(() => {});
    }
  });
}

/**
 * Run ffmpeg.wasm on several inputs at once (merge, add subtitles). `args`
 * gets the inputs' names inside ffmpeg's file system, in the order given.
 * Inputs are written as they are; pass a File for media, a string for text.
 */
export async function runFfmpegOnFiles(
  inputs: { name: string; data: File | string }[],
  outputExt: string,
  args: (inputs: string[], output: string) => string[],
  ctx: ConvertContext
): Promise<Uint8Array> {
  return runExclusive(ctx, async (ffmpeg) => {
    const names = inputs.map((input, i) => uniqueName(`in${i}`, input.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'tmp'));
    const outputName = uniqueName('job_output', outputExt);
    try {
      for (const [i, input] of inputs.entries()) {
        const name = names[i] ?? '';
        await ffmpeg.writeFile(name, typeof input.data === 'string' ? new TextEncoder().encode(input.data) : await fetchFile(input.data));
      }
      const code = await ffmpeg.exec(args(names, outputName));
      if (code !== 0) throw new EngineError('CONVERSION_FAILED', `FFmpeg exited with code ${code}`);
      return (await ffmpeg.readFile(outputName)) as Uint8Array;
    } finally {
      for (const name of names) await ffmpeg.deleteFile(name).catch(() => {});
      await ffmpeg.deleteFile(outputName).catch(() => {});
    }
  });
}

function getAudioMime(format: string): string {
  switch (format.toLowerCase()) {
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'aac':
      return 'audio/aac';
    case 'flac':
      return 'audio/flac';
    case 'ogg':
      return 'audio/ogg';
    case 'm4a':
      return 'audio/mp4';
    case 'opus':
      return 'audio/ogg';
    case 'webm':
      return 'audio/webm';
    default:
      return 'audio/mpeg';
  }
}

/** Round the picture down to even width and height (H.264 and VP8 in 4:2:0 need it). */
const EVEN_SIZE = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

/**
 * The scale filter for Video Converter: even sizes always, and with a
 * resolution cap the shorter side shrinks to it (never enlarged).
 */
export function videoSizeFilter(cap: number | null): string {
  if (!cap) return EVEN_SIZE;
  return `scale='if(lte(iw,ih),min(iw,${cap}),-2)':'if(lte(iw,ih),-2,min(ih,${cap}))',${EVEN_SIZE}`;
}

/** A GIF start time the clip doesn't reach. */
function startPastEnd(name: string, from: number): EngineError {
  return new EngineError('INVALID_OPTIONS', `"${name}" is shorter than ${from} seconds, so the GIF can't start there.`);
}

function getVideoMime(format: string): string {
  switch (format.toLowerCase()) {
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'mkv':
      return 'video/x-matroska';
    case 'gif':
      return 'image/gif';
    default:
      return 'video/mp4';
  }
}

export const ffmpegAudioEngine: BrowserEngine = {
  id: 'ffmpeg-audio',
  async run(
    files: File[],
    options: Record<string, string | number | boolean>,
    targetFormat: string,
    ctx: ConvertContext
  ): Promise<ConvertResult[]> {
    return runExclusive(ctx, async (ffmpeg) => {
      const results: ConvertResult[] = [];

      const bitrate = options.bitrate ? String(options.bitrate) : '320';
      const channels = options.channels === 'mono' ? '1' : '2';

      // Process one file at a time as per spec Section 6.3
      for (const file of files) {
        if (ctx.signal?.aborted) throw cancelledError();

        const ext = file.name.split('.').pop()?.toLowerCase() || 'tmp';
        const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
        const inputName = uniqueName('input', ext);
        const outputName = uniqueName('output', targetFormat);

        try {
          const fileData = await fetchFile(file);
          await ffmpeg.writeFile(inputName, fileData);

          const args = ['-i', inputName];

          if (targetFormat === 'mp3') {
            args.push('-b:a', `${bitrate}k`, '-ac', channels);
          } else if (targetFormat === 'wav') {
            args.push('-ac', channels);
          } else if (targetFormat === 'flac') {
            args.push('-ac', channels);
          } else if (targetFormat === 'aac' || targetFormat === 'm4a') {
            args.push('-c:a', 'aac', '-b:a', `${bitrate}k`, '-ac', channels);
          } else if (targetFormat === 'ogg') {
            args.push('-c:a', 'libvorbis', '-b:a', `${bitrate}k`, '-ac', channels);
          } else if (targetFormat === 'opus' || targetFormat === 'webm') {
            args.push('-vn', '-c:a', 'libopus', '-b:a', `${bitrate}k`, '-ac', channels);
          }

          args.push(outputName);

          const code = await ffmpeg.exec(args);
          if (code !== 0) {
            throw new EngineError('CONVERSION_FAILED', `FFmpeg transcode exited with code ${code}`);
          }

          const outData = (await ffmpeg.readFile(outputName)) as Uint8Array;
          const mime = getAudioMime(targetFormat);
          const outputBlob = new Blob([outData.buffer as ArrayBuffer], { type: mime });

          results.push({
            filename: `${baseName}.${targetFormat}`,
            blob: outputBlob,
            mime,
            sizeBytes: outputBlob.size,
          });

          // Free memory between files as instructed
          await ffmpeg.deleteFile(inputName);
          await ffmpeg.deleteFile(outputName);
        } catch (err) {
          if (ctx.signal?.aborted) throw cancelledError();
          await ffmpeg.deleteFile(inputName).catch(() => {});
          await ffmpeg.deleteFile(outputName).catch(() => {});
          if (err instanceof EngineError) throw err;
          throw new EngineError(
            'CONVERSION_FAILED',
            `Audio conversion failed for ${file.name}: ${(err as Error).message}`
          );
        }
      }

      return results;
    });
  },
};

export const ffmpegVideoEngine: BrowserEngine = {
  id: 'ffmpeg-video',
  async run(
    files: File[],
    options: Record<string, string | number | boolean>,
    targetFormat: string,
    ctx: ConvertContext
  ): Promise<ConvertResult[]> {
    return runExclusive(ctx, async (ffmpeg) => {
      const results: ConvertResult[] = [];

      const crf = options.crf ? String(options.crf) : '23';
      const fps = options.fps ? String(options.fps) : '15';
      const scaleWidth = options.scaleWidth ? String(options.scaleWidth) : '480';
      const size = videoSizeFilter(Number(options.resolution) || null);
      const from = Math.max(0, Number(options.start) || 0);
      const length = Math.max(0, Number(options.length) || 0);

      for (const file of files) {
        if (ctx.signal?.aborted) throw cancelledError();

        const ext = file.name.split('.').pop()?.toLowerCase() || 'tmp';
        const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
        const inputName = uniqueName('v_input', ext);
        const outputName = uniqueName('v_output', targetFormat);

        try {
          const fileData = await fetchFile(file);
          await ffmpeg.writeFile(inputName, fileData);

          const args: string[] = [];
          if (targetFormat === 'gif' && from > 0) args.push('-ss', String(from));
          args.push('-i', inputName);
          if (targetFormat === 'gif' && length > 0) args.push('-t', String(length));

          if (targetFormat === 'gif') {
            // Never enlarge: cap at the source width. Height -2 keeps it even.
            args.push('-vf', `fps=${fps},scale='min(iw,${scaleWidth})':-2:flags=lanczos`);
          } else if (targetFormat === 'mp4' || targetFormat === 'mov' || targetFormat === 'mkv') {
            // yuv420p and even sizes so every player can show it (a GIF is RGB and can be odd-sized).
            args.push('-vf', size, '-c:v', 'libx264', '-crf', crf, '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac');
            if (targetFormat !== 'mkv') args.push('-movflags', '+faststart');
          } else if (targetFormat === 'webm') {
            args.push('-vf', size, '-c:v', 'libvpx', '-crf', crf, '-b:v', '1M', '-pix_fmt', 'yuv420p', '-c:a', 'libvorbis');
          }

          args.push(outputName);

          const code = await ffmpeg.exec(args);
          const trimmed = targetFormat === 'gif' && from > 0;
          if (code !== 0) {
            throw new EngineError('CONVERSION_FAILED', `FFmpeg video execution failed with code ${code}`);
          }

          // A start past the end writes no file, or a GIF with no picture (a header and little else).
          const outData = (await ffmpeg.readFile(outputName).catch((err: unknown) => {
            if (trimmed) throw startPastEnd(file.name, from);
            throw err;
          })) as Uint8Array;
          if (trimmed && outData.length < 64) throw startPastEnd(file.name, from);
          const mime = getVideoMime(targetFormat);
          const outputBlob = new Blob([outData.buffer as ArrayBuffer], { type: mime });

          results.push({
            filename: `${baseName}.${targetFormat}`,
            blob: outputBlob,
            mime,
            sizeBytes: outputBlob.size,
          });

          await ffmpeg.deleteFile(inputName);
          await ffmpeg.deleteFile(outputName);
        } catch (err) {
          if (ctx.signal?.aborted) throw cancelledError();
          await ffmpeg.deleteFile(inputName).catch(() => {});
          await ffmpeg.deleteFile(outputName).catch(() => {});
          if (err instanceof EngineError) throw err;
          throw new EngineError(
            'CONVERSION_FAILED',
            `Video processing failed for ${file.name}: ${(err as Error).message}`
          );
        }
      }

      return results;
    });
  },
};
