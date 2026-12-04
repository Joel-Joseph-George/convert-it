import type * as MB from 'mediabunny';
import { forcedFfmpeg, loadMediabunny, UNSUPPORTED } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';

/** What the trim and compress pages need to know about a file before they start. */
export interface MediaInfo {
  /** Seconds. */
  duration: number;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Display size of the video track (0 for audio files). */
  width: number;
  height: number;
  /** Average frames per second (0 for audio files). */
  fps: number;
  /** Average bits per second of each track, 0 when unknown. */
  videoBitrate: number;
  audioBitrate: number;
  /** Keyframe times in seconds, sorted. A copy-only cut can start only at one of these. */
  keyframes: number[];
}

/** Keyframe lists longer than this are cut short (they only guide the UI). */
const MAX_KEYFRAMES = 20_000;

export function cancelled(): EngineError {
  return new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
}

export function openInput(mb: typeof MB, file: File): MB.Input {
  return new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
}

async function keyframeTimes(mb: typeof MB, track: MB.InputVideoTrack): Promise<number[]> {
  const sink = new mb.EncodedPacketSink(track);
  const times: number[] = [];
  let packet = await sink.getFirstKeyPacket({ metadataOnly: true });
  while (packet && times.length < MAX_KEYFRAMES) {
    times.push(packet.timestamp);
    packet = await sink.getNextKeyPacket(packet, { metadataOnly: true });
  }
  return times.sort((a, b) => a - b);
}

/**
 * Read duration, size, bitrates and keyframes with Mediabunny. Returns null
 * when the browser can't read the container (AVI, WMV...); the pages then
 * fall back to the `<video>` element's metadata.
 */
export async function probeMedia(file: File): Promise<MediaInfo | null> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const duration = await input.computeDuration();
    const info: MediaInfo = {
      duration,
      hasVideo: Boolean(video),
      hasAudio: Boolean(audio),
      width: 0,
      height: 0,
      fps: 0,
      videoBitrate: 0,
      audioBitrate: 0,
      keyframes: [],
    };
    if (video) {
      info.width = await video.getDisplayWidth();
      info.height = await video.getDisplayHeight();
      const stats = await video.computePacketStats(300);
      info.fps = Number.isFinite(stats.averagePacketRate) ? stats.averagePacketRate : 0;
      info.videoBitrate = Number.isFinite(stats.averageBitrate) ? stats.averageBitrate : 0;
      info.keyframes = await keyframeTimes(mb, video).catch(() => []);
    }
    if (audio) {
      const stats = await audio.computePacketStats(300);
      info.audioBitrate = Number.isFinite(stats.averageBitrate) ? stats.averageBitrate : 0;
    }
    return info;
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

/**
 * Set up and run one Mediabunny conversion with progress and cancel. Returns
 * null when the browser can't decode or encode a track this job needs, so the
 * caller can use ffmpeg.wasm instead.
 */
export async function runConversion(
  mb: typeof MB,
  options: MB.ConversionOptions,
  output: MB.Output<MB.OutputFormat, MB.BufferTarget>,
  needs: ('audio' | 'video')[],
  ctx: ConvertContext
): Promise<ArrayBuffer | null> {
  const conversion = await mb.Conversion.init({ showWarnings: false, ...options });
  const missing = conversion.discardedTracks.filter(
    (d) => UNSUPPORTED.has(d.reason) && needs.includes(d.track.type as 'audio' | 'video')
  );
  if (!conversion.isValid || missing.length) return null;
  conversion.onProgress = (progress) => ctx.onProgress(Math.min(99, Math.round(progress * 100)));
  const onAbort = (): void => void conversion.cancel();
  if (ctx.signal?.aborted) throw cancelled();
  ctx.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await conversion.execute();
  } finally {
    ctx.signal?.removeEventListener('abort', onAbort);
  }
  if (ctx.signal?.aborted) throw cancelled();
  return output.target.buffer;
}

/**
 * Try Mediabunny first and ffmpeg.wasm when it returns null or fails partway
 * (a decoder or encoder error). Our own EngineErrors (no sound, cancelled)
 * are shown as they are.
 */
export async function withFallback(
  ctx: ConvertContext,
  attempt: () => Promise<ConvertResult | null>,
  fallback: () => Promise<ConvertResult>
): Promise<ConvertResult> {
  if (ctx.signal?.aborted) throw cancelled();
  let result: ConvertResult | null = null;
  if (!forcedFfmpeg()) {
    try {
      result = await attempt();
    } catch (err) {
      if (ctx.signal?.aborted) throw cancelled();
      if (err instanceof EngineError) throw err;
      console.warn('Mediabunny could not finish this job; trying ffmpeg.wasm', err);
    }
  }
  if (!result) {
    try {
      result = await fallback();
    } catch (err) {
      if (ctx.signal?.aborted) throw cancelled();
      if (err instanceof EngineError) throw err;
      throw new EngineError('CONVERSION_FAILED', `This browser could not process the file: ${(err as Error).message}`);
    }
  }
  ctx.onProgress(100);
  return result;
}

export function toResult(data: ArrayBuffer | Uint8Array, filename: string, mime: string): ConvertResult {
  const blob = new Blob([data instanceof Uint8Array ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer) : data], { type: mime });
  return { filename, blob, mime, sizeBytes: blob.size };
}

/** ffmpeg.wasm, downloaded (32 MB) only when Mediabunny can't do the job. */
export async function ffmpeg(
  file: File,
  outputExt: string,
  args: (input: string, output: string) => string[],
  ctx: ConvertContext
): Promise<Uint8Array> {
  const { runFfmpegOnFile } = await import('../ffmpegEngine');
  return runFfmpegOnFile(file, outputExt, args, ctx);
}

/** Seconds as ffmpeg wants them. */
export const ffTime = (s: number): string => Math.max(0, s).toFixed(3);
