import type * as MB from 'mediabunny';
import { BrowserEngine, ConvertContext, ConvertResult, EngineError } from './types';

/**
 * Audio and video in the browser. Mediabunny reads and writes the files and
 * the browser's own WebCodecs encoders do the work, often with hardware help:
 * about 200 KB to download instead of ffmpeg.wasm's 32 MB. When the browser
 * can't read the file (AVI, WMV, FLV) or can't encode the format asked for,
 * the job falls back to ffmpeg.wasm, which is only downloaded then.
 *
 * MP3 has no WebCodecs encoder anywhere, so a small LAME encoder add-on is
 * loaded for it; FLAC and (on Firefox) AAC get add-ons the same way.
 *
 * Setting localStorage "convertit:media-engine" to "ffmpeg" skips Mediabunny,
 * to compare the two or to work around a browser bug.
 */

type AudioTarget = 'mp3' | 'wav' | 'aac' | 'flac' | 'ogg' | 'm4a';
type VideoTarget = 'mp4' | 'webm';

const AUDIO_MIME: Record<AudioTarget, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
};
const VIDEO_MIME: Record<VideoTarget, string> = { mp4: 'video/mp4', webm: 'video/webm' };

/** The codec Mediabunny encodes each audio target with. Ogg gets Opus (browsers have no Vorbis encoder). */
export const AUDIO_CODEC: Record<AudioTarget, MB.AudioCodec> = {
  mp3: 'mp3',
  wav: 'pcm-s16',
  aac: 'aac',
  flac: 'flac',
  ogg: 'opus',
  m4a: 'aac',
};

/** Video quality choices (labelled as x264 CRF values) as Mediabunny bitrate levels. */
export function videoQuality(mb: typeof MB, crf: string): MB.Quality {
  if (Number(crf) <= 18) return mb.QUALITY_VERY_HIGH;
  if (Number(crf) >= 28) return mb.QUALITY_MEDIUM;
  return mb.QUALITY_HIGH;
}

/** Tracks dropped for one of these reasons mean the browser can't do the job; anything else is a choice. */
export const UNSUPPORTED = new Set<MB.DiscardedTrack['reason']>(['unknown_source_codec', 'undecodable_source_codec', 'no_encodable_target_codec']);

function cancelled(): EngineError {
  return new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
}

/** True when the user asked to skip Mediabunny (see the comment at the top). */
export function forcedFfmpeg(): boolean {
  try {
    return globalThis.localStorage?.getItem('convertit:media-engine') === 'ffmpeg';
  } catch {
    return false;
  }
}

const baseName = (name: string): string => name.substring(0, name.lastIndexOf('.')) || name;

let mediabunny: Promise<typeof MB> | null = null;
export const loadMediabunny = (): Promise<typeof MB> => (mediabunny ??= import('mediabunny'));

/** Register an encoder add-on once, only if the browser can't encode the codec itself. */
const addOns = new Map<string, Promise<void>>();
export function ensureEncoder(mb: typeof MB, codec: MB.AudioCodec): Promise<void> {
  const register = async (): Promise<void> => {
    if (await mb.canEncodeAudio(codec)) return;
    if (codec === 'mp3') (await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
    else if (codec === 'flac') (await import('@mediabunny/flac-encoder')).registerFlacEncoder();
    else if (codec === 'aac') (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  };
  if (!['mp3', 'flac', 'aac'].includes(codec)) return Promise.resolve();
  let pending = addOns.get(codec);
  if (!pending) {
    pending = register().catch((err: unknown) => {
      addOns.delete(codec);
      throw err;
    });
    addOns.set(codec, pending);
  }
  return pending;
}

function outputFormat(mb: typeof MB, target: AudioTarget | VideoTarget): MB.OutputFormat {
  switch (target) {
    case 'mp3': return new mb.Mp3OutputFormat();
    case 'wav': return new mb.WavOutputFormat();
    case 'aac': return new mb.AdtsOutputFormat();
    case 'flac': return new mb.FlacOutputFormat();
    case 'ogg': return new mb.OggOutputFormat();
    case 'm4a': return new mb.Mp4OutputFormat({ fastStart: 'in-memory' });
    case 'mp4': return new mb.Mp4OutputFormat({ fastStart: 'in-memory' });
    case 'webm': return new mb.WebMOutputFormat();
  }
}

/**
 * Convert one file with Mediabunny. Returns null when the browser can't do
 * this job (unreadable container, missing decoder or encoder), so the caller
 * can hand it to ffmpeg.wasm instead.
 */
async function convertWithMediabunny(
  file: File,
  target: AudioTarget | VideoTarget,
  setup: (mb: typeof MB) => Pick<MB.ConversionOptions, 'video' | 'audio'>,
  needs: ('audio' | 'video')[],
  ctx: ConvertContext,
): Promise<Blob | null> {
  const mb = await loadMediabunny();
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    if (!(await input.canRead())) return null;
    const hasAudio = Boolean(await input.getPrimaryAudioTrack());
    if (needs.includes('audio') && target !== 'mp4' && target !== 'webm' && !hasAudio) {
      throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no sound to convert.`);
    }
    const audioCodec = target === 'mp4' ? 'aac' : target === 'webm' ? 'opus' : AUDIO_CODEC[target];
    if (hasAudio) await ensureEncoder(mb, audioCodec);

    const output = new mb.Output({ format: outputFormat(mb, target), target: new mb.BufferTarget() });
    const conversion = await mb.Conversion.init({ input, output, ...setup(mb) });
    const missing = conversion.discardedTracks.filter((d) => UNSUPPORTED.has(d.reason) && needs.includes(d.track.type as 'audio' | 'video'));
    if (!conversion.isValid || missing.length) return null;

    conversion.onProgress = (progress) => ctx.onProgress(Math.min(99, Math.round(progress * 100)));
    const onAbort = (): void => void conversion.cancel();
    ctx.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await conversion.execute();
    } finally {
      ctx.signal?.removeEventListener('abort', onAbort);
    }
    if (ctx.signal?.aborted) throw cancelled();
    const buffer = output.target.buffer;
    if (!buffer) return null;
    const mime = target in VIDEO_MIME ? VIDEO_MIME[target as VideoTarget] : AUDIO_MIME[target as AudioTarget];
    return new Blob([buffer], { type: mime });
  } finally {
    input.dispose();
  }
}

/** Run Mediabunny, and ffmpeg.wasm for any file it can't handle. */
async function eachFile(
  files: File[],
  ctx: ConvertContext,
  attempt: (file: File) => Promise<Blob | null>,
  fallback: () => Promise<BrowserEngine>,
  rerun: (engine: BrowserEngine, file: File) => Promise<ConvertResult[]>,
  name: (file: File) => string,
): Promise<ConvertResult[]> {
  const results: ConvertResult[] = [];
  for (const file of files) {
    if (ctx.signal?.aborted) throw cancelled();
    let blob: Blob | null = null;
    if (!forcedFfmpeg()) {
      try {
        blob = await attempt(file);
      } catch (err) {
        if (ctx.signal?.aborted) throw cancelled();
        if (err instanceof EngineError) throw err;
        // A decoder or encoder error partway through: ffmpeg.wasm may still manage it.
        console.warn(`Mediabunny could not convert ${file.name}; trying ffmpeg.wasm`, err);
      }
    }
    if (blob) {
      results.push({ filename: name(file), blob, mime: blob.type, sizeBytes: blob.size });
    } else {
      results.push(...(await rerun(await fallback(), file)));
    }
  }
  return results;
}

const ffmpegAudio = async (): Promise<BrowserEngine> => (await import('./ffmpegEngine')).ffmpegAudioEngine;
const ffmpegVideo = async (): Promise<BrowserEngine> => (await import('./ffmpegEngine')).ffmpegVideoEngine;

export const mediaAudioEngine: BrowserEngine = {
  id: 'media-audio',
  async run(files, options, targetFormat, ctx) {
    const target = targetFormat as AudioTarget;
    if (!(target in AUDIO_CODEC)) throw new EngineError('INVALID_OPTIONS', `Unsupported audio format: ${targetFormat}`);
    const kbps = Number(options.bitrate ?? 320);
    const channels = options.channels === 'mono' ? 1 : 2;
    const codec = AUDIO_CODEC[target];
    const lossy = !['pcm-s16', 'flac'].includes(codec);
    const results = await eachFile(
      files,
      ctx,
      (file) => convertWithMediabunny(file, target, () => ({
        video: { discard: true },
        audio: {
          codec,
          numberOfChannels: channels,
          // Opus only runs at 48 kHz; MP3 and AAC top out at 48 kHz too.
          ...(codec === 'opus' ? { sampleRate: 48000 } : {}),
          ...(lossy ? { bitrate: kbps * 1000 } : {}),
          forceTranscode: true,
        },
      }), ['audio'], ctx),
      ffmpegAudio,
      (engine, file) => engine.run([file], options, targetFormat, ctx),
      (file) => `${baseName(file.name)}.${target}`,
    );
    ctx.onProgress(100);
    return results;
  },
};

export const mediaVideoEngine: BrowserEngine = {
  id: 'media-video',
  async run(files, options, targetFormat, ctx) {
    if (targetFormat === 'gif') {
      const { videoToGif } = await import('./gifEncoder');
      const results = await eachFile(
        files,
        ctx,
        (file) => videoToGif(file, Number(options.fps ?? 15), Number(options.scaleWidth ?? 480), ctx),
        ffmpegVideo,
        (engine, file) => engine.run([file], options, targetFormat, ctx),
        (file) => `${baseName(file.name)}.gif`,
      );
      ctx.onProgress(100);
      return results;
    }
    const target = targetFormat as VideoTarget;
    if (!(target in VIDEO_MIME)) throw new EngineError('INVALID_OPTIONS', `Unsupported video format: ${targetFormat}`);
    const crf = String(options.crf ?? '23');
    const results = await eachFile(
      files,
      ctx,
      (file) => convertWithMediabunny(file, target, (mb) => ({
        video: { codec: target === 'mp4' ? 'avc' : 'vp9', bitrate: videoQuality(mb, crf), forceTranscode: true },
        audio: { codec: target === 'mp4' ? 'aac' : 'opus', bitrate: mb.QUALITY_HIGH, ...(target === 'webm' ? { sampleRate: 48000 } : {}) },
      }), ['video', 'audio'], ctx),
      ffmpegVideo,
      (engine, file) => engine.run([file], options, targetFormat, ctx),
      (file) => `${baseName(file.name)}.${target}`,
    );
    ctx.onProgress(100);
    return results;
  },
};
