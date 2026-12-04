import type * as MB from 'mediabunny';
import { ensureEncoder, loadMediabunny } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';
import { ffmpeg, openInput, probeMedia, runConversion, toResult, withFallback, type MediaInfo } from './common';
import {
  audioBitrateFor,
  baseName,
  capResolution,
  estimateBytes,
  MIN_VIDEO_BITRATE,
  presetVideoBitrate,
  targetVideoBitrate,
  videoContainerFor,
  type QualityPreset,
  type VideoContainer,
} from './mediaMath';

/**
 * Compress Video: re-encode at a lower bitrate, optionally smaller and
 * without sound. Either aim for a file size (bitrate = size / duration) or
 * pick a quality preset (bitrate from the output's pixels per second).
 */

export interface CompressOptions {
  mode: 'size' | 'quality';
  /** Target size in megabytes (mode 'size'). */
  targetMB: number;
  /** Quality preset (mode 'quality'). */
  preset: QualityPreset;
  /** Cap on the shorter side in pixels (720 for 720p); null keeps the original. */
  maxResolution: number | null;
  dropAudio: boolean;
}

export interface CompressPlan {
  width: number;
  height: number;
  /** Bits per second. */
  videoBitrate: number;
  audioBitrate: number;
  estimatedBytes: number;
  /** Set when the target can't be met at a watchable quality. */
  warning?: string;
}

/** Work out the output size, bitrates and expected file size before encoding. */
export function planCompression(info: MediaInfo, opts: CompressOptions): CompressPlan {
  const { width, height } = capResolution(info.width || 1280, info.height || 720, opts.maxResolution);
  const duration = info.duration;
  const hasAudio = info.hasAudio && !opts.dropAudio;
  if (opts.mode === 'size') {
    const targetBytes = opts.targetMB * 1024 * 1024;
    const total = (targetBytes * 8) / Math.max(duration, 0.001);
    const audioBitrate = hasAudio ? audioBitrateFor(total) : 0;
    const wanted = targetVideoBitrate(targetBytes, duration, audioBitrate);
    // No point going above the source's own bitrate.
    const cap = info.videoBitrate > 0 ? Math.round(info.videoBitrate) : Infinity;
    const videoBitrate = Math.max(MIN_VIDEO_BITRATE, Math.min(wanted, cap));
    const plan: CompressPlan = {
      width,
      height,
      videoBitrate,
      audioBitrate,
      estimatedBytes: estimateBytes(videoBitrate, audioBitrate, duration),
    };
    if (wanted < MIN_VIDEO_BITRATE) {
      plan.warning = `${opts.targetMB} MB is too small for a video this long. Try a larger size or drop the sound.`;
    } else if (wanted / (width * height * Math.max(info.fps || 30, 1)) < 0.02) {
      plan.warning = 'That is very little data per frame, so it will look blocky. A lower resolution will look cleaner.';
    }
    return plan;
  }
  const audioBitrate = hasAudio ? (opts.preset === 'small' ? 64_000 : opts.preset === 'medium' ? 96_000 : 128_000) : 0;
  const videoBitrate = presetVideoBitrate(opts.preset, width, height, info.fps, info.videoBitrate);
  return { width, height, videoBitrate, audioBitrate, estimatedBytes: estimateBytes(videoBitrate, audioBitrate, duration) };
}

const MIME: Record<VideoContainer, string> = { mp4: 'video/mp4', webm: 'video/webm' };

async function compressWithMediabunny(file: File, info: MediaInfo, plan: CompressPlan, dropAudio: boolean, ctx: ConvertContext): Promise<ConvertResult | null> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const container = videoContainerFor(file.name);
    const format = container === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
    const output = new mb.Output({ format, target: new mb.BufferTarget() });
    const audioCodec: MB.AudioCodec = container === 'mp4' ? 'aac' : 'opus';
    if (info.hasAudio && !dropAudio) await ensureEncoder(mb, audioCodec);
    const resize = plan.width !== info.width || plan.height !== info.height;
    const buffer = await runConversion(
      mb,
      {
        input,
        output,
        tracks: 'primary',
        video: {
          codec: container === 'mp4' ? 'avc' : 'vp9',
          bitrate: plan.videoBitrate,
          forceTranscode: true,
          ...(resize ? { width: plan.width, height: plan.height, fit: 'fill' as const } : {}),
        },
        audio: dropAudio
          ? { discard: true }
          : {
              codec: audioCodec,
              bitrate: plan.audioBitrate || 96_000,
              forceTranscode: true,
              ...(audioCodec === 'opus' ? { sampleRate: 48000 } : {}),
            },
      },
      output,
      dropAudio ? ['video'] : ['video', 'audio'],
      ctx
    );
    return buffer ? toResult(buffer, `${baseName(file.name)}-compressed.${container}`, MIME[container]) : null;
  } finally {
    input.dispose();
  }
}

function compressWithFfmpeg(file: File, plan: CompressPlan, dropAudio: boolean, ctx: ConvertContext): Promise<ConvertResult> {
  const container = videoContainerFor(file.name);
  const kbps = Math.max(1, Math.round(plan.videoBitrate / 1000));
  const audioKbps = Math.max(32, Math.round((plan.audioBitrate || 96_000) / 1000));
  return ffmpeg(
    file,
    container,
    (inp, out) => [
      '-i', inp,
      '-vf', `scale=${plan.width}:${plan.height}`,
      ...(container === 'mp4'
        ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`]
        : ['-c:v', 'libvpx', '-b:v', `${kbps}k`, '-maxrate', `${kbps}k`]),
      ...(dropAudio ? ['-an'] : container === 'mp4' ? ['-c:a', 'aac', '-b:a', `${audioKbps}k`] : ['-c:a', 'libvorbis', '-b:a', `${audioKbps}k`]),
      out,
    ],
    ctx
  ).then((data) => toResult(data, `${baseName(file.name)}-compressed.${container}`, MIME[container]));
}

/**
 * Compress one video. `info` comes from probeMedia (the page already has
 * it); without it the file is probed here. Planning needs the duration and
 * size Mediabunny reads, so files it can't open at all are refused with a
 * clear message; encoder or decoder failures still fall back to ffmpeg.wasm.
 */
export async function compressVideo(
  file: File,
  opts: CompressOptions,
  ctx: ConvertContext,
  info?: MediaInfo | null
): Promise<ConvertResult & { plan: CompressPlan }> {
  const probed = info ?? (await probeMedia(file));
  if (!probed) {
    throw new EngineError('CONVERSION_FAILED', `Could not read "${file.name}". Try converting it to MP4 first.`);
  }
  if (!probed.hasVideo) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no video track.`);
  const plan = planCompression(probed, opts);
  const dropAudio = opts.dropAudio || !probed.hasAudio;
  const result = await withFallback(
    ctx,
    () => compressWithMediabunny(file, probed, plan, dropAudio, ctx),
    () => compressWithFfmpeg(file, plan, dropAudio, ctx)
  );
  return { ...result, plan };
}
