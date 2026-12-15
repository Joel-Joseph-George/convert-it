import type * as MB from 'mediabunny';
import { forcedFfmpeg, loadMediabunny } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';
import { cancelled, openInput, toResult } from './common';
import { baseName } from './mediaMath';

/**
 * Merge Videos: join clips end to end.
 *
 * When every clip has the same codecs, picture size and encoder settings (clips
 * from one phone or one export), the packets are copied into the new file as
 * they are: fast, and no quality is lost. Otherwise ffmpeg.wasm re-encodes
 * them to the first clip's size (others are letterboxed), adding silence for
 * clips without sound.
 */

export type MergeVideoFormat = 'mp4' | 'webm';
export const MERGE_VIDEO_MIME: Record<MergeVideoFormat, string> = { mp4: 'video/mp4', webm: 'video/webm' };

export interface MergeVideoOptions {
  format: MergeVideoFormat;
}

/** Outputs larger than this would not fit in the browser's memory on most phones. */
export const MAX_MERGE_BYTES = 2 * 1024 * 1024 * 1024;

const sameBytes = (a: unknown, b: unknown): boolean => {
  const view = (x: unknown): Uint8Array | null =>
    x instanceof ArrayBuffer ? new Uint8Array(x) : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : null;
  const va = view(a);
  const vb = view(b);
  if (!va || !vb) return va === vb;
  return va.length === vb.length && va.every((v, i) => v === vb[i]);
};

/** The part of a decoder config that must match for packets to be copied across files. */
interface TrackKey {
  codec: string;
  config: string;
  description: unknown;
}

const keyMatches = (a: TrackKey | null, b: TrackKey | null): boolean =>
  a === null || b === null ? a === b : a.codec === b.codec && a.config === b.config && sameBytes(a.description, b.description);

interface Clip {
  input: MB.Input;
  video: MB.InputVideoTrack;
  audio: MB.InputAudioTrack | null;
}

async function videoKey(t: MB.InputVideoTrack): Promise<TrackKey | null> {
  const codec = await t.getCodec();
  const cfg = await t.getDecoderConfig();
  if (!codec || !cfg) return null;
  return { codec, config: `${cfg.codec}|${t.codedWidth}x${t.codedHeight}|${await t.getRotation()}`, description: cfg.description };
}

async function audioKey(t: MB.InputAudioTrack | null): Promise<TrackKey | null> {
  if (!t) return null;
  const codec = await t.getCodec();
  const cfg = await t.getDecoderConfig();
  if (!codec || !cfg) return null;
  return { codec, config: `${cfg.codec}|${cfg.sampleRate}|${cfg.numberOfChannels}`, description: cfg.description };
}

/** Copy packets when every clip matches the first and the container takes their codecs; null otherwise. */
async function copyJoin(mb: typeof MB, files: File[], format: MergeVideoFormat, ctx: ConvertContext): Promise<ArrayBuffer | null> {
  const opened: MB.Input[] = [];
  const clips: Clip[] = [];
  try {
    for (const file of files) {
      const input = openInput(mb, file);
      opened.push(input);
      if (!(await input.canRead())) return null;
      const video = await input.getPrimaryVideoTrack();
      if (!video) throw new EngineError('INVALID_OPTIONS', `"${file.name}" has no picture to merge.`);
      clips.push({ input, video, audio: await input.getPrimaryAudioTrack() });
    }
    const first = clips[0];
    if (!first) return null;
    const vKey = await videoKey(first.video);
    const aKey = await audioKey(first.audio);
    if (!vKey) return null;
    for (const clip of clips.slice(1)) {
      if (!keyMatches(vKey, await videoKey(clip.video)) || !keyMatches(aKey, await audioKey(clip.audio))) return null;
    }
    const outFormat = format === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
    if (!outFormat.getSupportedVideoCodecs().includes(vKey.codec as MB.VideoCodec)) return null;
    if (aKey && !outFormat.getSupportedAudioCodecs().includes(aKey.codec as MB.AudioCodec)) return null;

    const output = new mb.Output({ format: outFormat, target: new mb.BufferTarget() });
    const videoOut = new mb.EncodedVideoPacketSource(vKey.codec as MB.VideoCodec);
    output.addVideoTrack(videoOut, { rotation: await first.video.getRotation() });
    const audioOut = aKey ? new mb.EncodedAudioPacketSource(aKey.codec as MB.AudioCodec) : null;
    if (audioOut) output.addAudioTrack(audioOut);
    await output.start();

    const vConfig = await first.video.getDecoderConfig();
    const aConfig = first.audio ? await first.audio.getDecoderConfig() : null;
    const total = (await Promise.all(clips.map((c) => c.input.computeDuration()))).reduce((a, b) => a + b, 0) || 1;
    let offset = 0;
    let firstVideo = true;
    let firstAudio = true;
    for (const clip of clips) {
      const start = await clip.input.getFirstTimestamp();
      let end = 0;
      const vIt = new mb.EncodedPacketSink(clip.video).packets();
      const aIt = clip.audio && audioOut ? new mb.EncodedPacketSink(clip.audio).packets() : null;
      let v = await vIt.next();
      let a = aIt ? await aIt.next() : null;
      // Interleave the two tracks by time, as the muxer expects.
      while (!v.done || (a && !a.done)) {
        if (ctx.signal?.aborted) {
          await output.cancel();
          throw cancelled();
        }
        const takeVideo = !v.done && (!a || a.done || v.value.timestamp <= a.value.timestamp);
        const packet = takeVideo ? (v.value as MB.EncodedPacket) : ((a as IteratorResult<MB.EncodedPacket>).value as MB.EncodedPacket);
        const moved = packet.clone({ timestamp: Math.max(0, packet.timestamp - start + offset) });
        end = Math.max(end, packet.timestamp - start + packet.duration);
        if (takeVideo) {
          await videoOut.add(moved, firstVideo && vConfig ? { decoderConfig: vConfig } : undefined);
          firstVideo = false;
          v = await vIt.next();
        } else if (audioOut && aIt) {
          await audioOut.add(moved, firstAudio && aConfig ? { decoderConfig: aConfig } : undefined);
          firstAudio = false;
          a = await aIt.next();
        }
        ctx.onProgress(Math.min(99, Math.round(((offset + packet.timestamp - start) / total) * 100)));
      }
      offset += end;
    }
    await output.finalize();
    return output.target.buffer;
  } finally {
    for (const input of opened) input.dispose();
  }
}

/** ffmpeg filter that scales and pads every clip to w×h, adds silence where a clip has none, and joins them. */
export function concatFilter(clips: { hasAudio: boolean; duration: number }[], width: number, height: number): string {
  const w = Math.max(2, Math.round(width / 2) * 2);
  const h = Math.max(2, Math.round(height / 2) * 2);
  const parts: string[] = [];
  const inputs: string[] = [];
  clips.forEach((clip, i) => {
    parts.push(
      `[${i}:v:0]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`,
    );
    parts.push(
      clip.hasAudio
        ? `[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${Math.max(0.1, clip.duration).toFixed(3)}[a${i}]`,
    );
    inputs.push(`[v${i}][a${i}]`);
  });
  parts.push(`${inputs.join('')}concat=n=${clips.length}:v=1:a=1[v][a]`);
  return parts.join(';');
}

/** Picture size, sound and length, without the keyframe scan of probeMedia. Null when the browser can't read the file. */
async function quickProbe(mb: typeof MB, file: File): Promise<{ width: number; height: number; hasAudio: boolean; duration: number } | null> {
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const video = await input.getPrimaryVideoTrack();
    return {
      width: video ? await video.getDisplayWidth() : 0,
      height: video ? await video.getDisplayHeight() : 0,
      hasAudio: Boolean(await input.getPrimaryAudioTrack()),
      duration: await input.computeDuration(),
    };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

async function reencodeJoin(files: File[], format: MergeVideoFormat, ctx: ConvertContext): Promise<Uint8Array> {
  const mb = await loadMediabunny();
  const infos = await Promise.all(files.map((f) => quickProbe(mb, f)));
  const unreadable = files.filter((_, i) => !infos[i]);
  if (unreadable.length) {
    throw new EngineError(
      'UNSUPPORTED_FILE_TYPE',
      `This browser can't read ${unreadable.map((f) => `"${f.name}"`).join(', ')} well enough to merge it. Convert it to MP4 with the Video Converter first.`,
    );
  }
  const first = infos[0];
  const clips = infos.map((info) => ({ hasAudio: info?.hasAudio ?? false, duration: info?.duration ?? 0 }));
  // Silence for a clip without sound needs the clip's length.
  const unknown = clips.findIndex((c) => !c.hasAudio && !(c.duration > 0));
  if (unknown !== -1) throw new EngineError('CONVERSION_FAILED', `This browser could not read the length of "${files[unknown]?.name ?? ''}".`);
  const width = first?.width || 1280;
  const height = first?.height || 720;
  const { runFfmpegOnFiles } = await import('../ffmpegEngine');
  const codec = format === 'mp4' ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'] : ['-c:v', 'libvpx', '-crf', '30', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-b:a', '128k'];
  return runFfmpegOnFiles(
    files.map((f) => ({ name: f.name, data: f })),
    format,
    (names, out) => [
      ...names.flatMap((n) => ['-i', n]),
      '-filter_complex',
      concatFilter(clips, width, height),
      '-map',
      '[v]',
      '-map',
      '[a]',
      ...codec,
      out,
    ],
    ctx,
  );
}

export async function mergeVideos(files: File[], opts: MergeVideoOptions, ctx: ConvertContext): Promise<ConvertResult> {
  if (files.length < 2) throw new EngineError('INVALID_OPTIONS', 'Add at least two videos to merge.');
  if (files.reduce((s, f) => s + f.size, 0) > MAX_MERGE_BYTES) {
    throw new EngineError('FILE_TOO_LARGE', 'These videos add up to more than 2 GB, too much to merge in the browser.');
  }
  const format: MergeVideoFormat = opts.format === 'webm' ? 'webm' : 'mp4';
  const name = `${baseName(files[0]?.name ?? 'video')}-merged.${format}`;
  let data: ArrayBuffer | Uint8Array | null = null;
  if (!forcedFfmpeg()) {
    try {
      data = await copyJoin(await loadMediabunny(), files, format, ctx);
    } catch (err) {
      if (ctx.signal?.aborted) throw cancelled();
      if (err instanceof EngineError) throw err;
      console.warn('Could not copy the clips as they are; re-encoding', err);
    }
  }
  data ??= await reencodeJoin(files, format, ctx);
  ctx.onProgress(100);
  return toResult(data, name, MERGE_VIDEO_MIME[format]);
}
