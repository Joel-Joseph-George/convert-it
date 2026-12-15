import type * as MB from 'mediabunny';
import { ensureEncoder, loadMediabunny } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';
import { ffmpeg, ffTime, openInput, runConversion, toResult, withFallback } from './common';
import { applyFades, baseName, sameAudioFormat, videoContainerFor, type AudioOut, type VideoContainer } from './mediaMath';

/**
 * Trim Video and Trim Audio. Video is cut without re-encoding by default:
 * the packets are copied, so the cut starts at the keyframe at or before the
 * chosen start. "Exact cut" re-encodes the video so it starts on the chosen
 * frame (the sound is still copied when the container allows).
 */

export interface VideoTrimOptions {
  start: number;
  end: number;
  /** Re-encode the video so the cut lands on the exact frame. */
  exact: boolean;
}

export const VIDEO_MIME: Record<VideoContainer, string> = { mp4: 'video/mp4', webm: 'video/webm' };

export function videoOutput(mb: typeof MB, container: VideoContainer): MB.Output<MB.OutputFormat, MB.BufferTarget> {
  const format = container === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
  return new mb.Output({ format, target: new mb.BufferTarget() });
}

/**
 * Audio options for a container: copy the track when the container can hold
 * its codec, otherwise encode AAC (MP4) or Opus (WebM).
 */
export async function audioFor(
  mb: typeof MB,
  format: MB.OutputFormat,
  container: VideoContainer,
  track: MB.InputAudioTrack,
  extra: MB.ConversionAudioOptions = {}
): Promise<MB.ConversionAudioOptions> {
  const codec = await track.getCodec();
  if (codec && format.getSupportedAudioCodecs().includes(codec) && !extra.forceTranscode) return extra;
  const target: MB.AudioCodec = container === 'mp4' ? 'aac' : 'opus';
  await ensureEncoder(mb, target);
  return { ...extra, codec: target, ...(target === 'opus' ? { sampleRate: 48000 } : {}) };
}

/** The keyframe a copy-only cut starting at `time` really starts at. */
export async function keyframeAtOrBefore(mb: typeof MB, track: MB.InputVideoTrack, time: number): Promise<number> {
  const sink = new mb.EncodedPacketSink(track);
  const key = await sink.getKeyPacket(time, { metadataOnly: true });
  if (key) return key.timestamp;
  return (await sink.getFirstKeyPacket({ metadataOnly: true }))?.timestamp ?? time;
}

async function trimVideoWithMediabunny(file: File, opts: VideoTrimOptions, ctx: ConvertContext): Promise<ConvertResult | null> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no video track.`);
    const container = videoContainerFor(file.name);
    const output = videoOutput(mb, container);
    const start = opts.exact ? opts.start : await keyframeAtOrBefore(mb, video, opts.start);
    const videoOptions: MB.ConversionVideoOptions = opts.exact ? { forceTranscode: true, bitrate: mb.QUALITY_HIGH } : {};
    const buffer = await runConversion(
      mb,
      {
        input,
        output,
        tracks: 'primary',
        trim: { start, end: opts.end },
        video: videoOptions,
        audio: (track) => audioFor(mb, output.format, container, track),
      },
      output,
      ['video'],
      ctx
    );
    return buffer ? toResult(buffer, `${baseName(file.name)}-trimmed.${container}`, VIDEO_MIME[container]) : null;
  } finally {
    input.dispose();
  }
}

function trimVideoWithFfmpeg(file: File, opts: VideoTrimOptions, ctx: ConvertContext): Promise<ConvertResult> {
  const container = videoContainerFor(file.name);
  const length = ffTime(opts.end - opts.start);
  return ffmpeg(
    file,
    container,
    (inp, out) =>
      opts.exact
        ? [
            '-ss', ffTime(opts.start), '-i', inp, '-t', length,
            ...(container === 'mp4'
              ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-c:a', 'aac']
              : ['-c:v', 'libvpx', '-crf', '12', '-b:v', '2M', '-c:a', 'libvorbis']),
            out,
          ]
        : // Input seeking with stream copy starts at the keyframe before the start.
          ['-ss', ffTime(opts.start), '-i', inp, '-t', length, '-c', 'copy', '-avoid_negative_ts', 'make_zero', out],
    ctx
  ).then((data) => toResult(data, `${baseName(file.name)}-trimmed.${container}`, VIDEO_MIME[container]));
}

export function trimVideo(file: File, opts: VideoTrimOptions, ctx: ConvertContext): Promise<ConvertResult> {
  if (!(opts.end > opts.start)) throw new EngineError('INVALID_OPTIONS', 'The end must be after the start.');
  return withFallback(
    ctx,
    () => trimVideoWithMediabunny(file, opts, ctx),
    () => trimVideoWithFfmpeg(file, opts, ctx)
  );
}

export interface AudioTrimOptions {
  start: number;
  end: number;
  /** Seconds; 0 for none. */
  fadeIn: number;
  fadeOut: number;
  /** 'same' keeps the input's format where the browser can write it. */
  format: 'same' | AudioOut;
}

export const AUDIO_MIME: Record<AudioOut, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
};
export const AUDIO_CODEC: Record<AudioOut, MB.AudioCodec> = { mp3: 'mp3', wav: 'pcm-s16', m4a: 'aac', flac: 'flac', ogg: 'opus' };

export function audioOutput(mb: typeof MB, format: AudioOut): MB.Output<MB.OutputFormat, MB.BufferTarget> {
  const f =
    format === 'mp3' ? new mb.Mp3OutputFormat()
      : format === 'wav' ? new mb.WavOutputFormat()
        : format === 'flac' ? new mb.FlacOutputFormat()
          : format === 'ogg' ? new mb.OggOutputFormat()
            : new mb.Mp4OutputFormat({ fastStart: 'in-memory' });
  return new mb.Output({ format: f, target: new mb.BufferTarget() });
}

export const outputAudioFormat = (file: File, format: AudioTrimOptions['format']): AudioOut =>
  format === 'same' ? sameAudioFormat(file.name) : format;

/** Multiply one decoded audio sample by the fade envelope. */
function fadeSample(mb: typeof MB, sample: MB.AudioSample, offset: number, opts: AudioTrimOptions): MB.AudioSample {
  const duration = opts.end - opts.start;
  const end = offset + sample.duration;
  if ((opts.fadeIn <= 0 || offset >= opts.fadeIn) && (opts.fadeOut <= 0 || end <= duration - opts.fadeOut)) return sample;
  const channels = sample.numberOfChannels;
  const frames = sample.numberOfFrames;
  const data = new Float32Array(channels * frames);
  for (let c = 0; c < channels; c++) {
    const plane = data.subarray(c * frames, (c + 1) * frames);
    sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
    applyFades(plane, sample.sampleRate, offset, duration, opts.fadeIn, opts.fadeOut);
  }
  const faded = new mb.AudioSample({
    data,
    format: 'f32-planar',
    numberOfChannels: channels,
    sampleRate: sample.sampleRate,
    timestamp: sample.timestamp,
  });
  sample.close();
  return faded;
}

async function trimAudioWithMediabunny(file: File, opts: AudioTrimOptions, ctx: ConvertContext): Promise<ConvertResult | null> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no sound to trim.`);
    const format = outputAudioFormat(file, opts.format);
    const codec = AUDIO_CODEC[format];
    const fades = opts.fadeIn > 0 || opts.fadeOut > 0;
    const sourceCodec = await track.getCodec();
    // Same codec and no fades: copy the packets, no quality loss.
    const copy = !fades && sourceCodec === codec;
    if (!copy) await ensureEncoder(mb, codec);
    const output = audioOutput(mb, format);
    const lossy = !['pcm-s16', 'flac'].includes(codec);
    const audio: MB.ConversionAudioOptions = copy
      ? {}
      : {
          codec,
          forceTranscode: true,
          ...(codec === 'opus' ? { sampleRate: 48000 } : {}),
          ...(lossy ? { bitrate: 192_000 } : {}),
          ...(fades
            ? {
                // Sample timestamps here are already relative to the trimmed output (0 = new start).
                process: (sample: MB.AudioSample) => fadeSample(mb, sample, sample.timestamp, opts),
              }
            : {}),
        };
    const buffer = await runConversion(
      mb,
      { input, output, tracks: 'primary', video: { discard: true }, trim: { start: opts.start, end: opts.end }, audio },
      output,
      ['audio'],
      ctx
    );
    return buffer ? toResult(buffer, `${baseName(file.name)}-trimmed.${format}`, AUDIO_MIME[format]) : null;
  } finally {
    input.dispose();
  }
}

export const FFMPEG_AUDIO_ARGS: Record<AudioOut, string[]> = {
  mp3: ['-c:a', 'libmp3lame', '-b:a', '192k'],
  wav: ['-c:a', 'pcm_s16le'],
  m4a: ['-c:a', 'aac', '-b:a', '192k'],
  flac: ['-c:a', 'flac'],
  ogg: ['-c:a', 'libvorbis', '-b:a', '192k'],
};

function trimAudioWithFfmpeg(file: File, opts: AudioTrimOptions, ctx: ConvertContext): Promise<ConvertResult> {
  const format = outputAudioFormat(file, opts.format);
  const duration = opts.end - opts.start;
  const filters = [
    opts.fadeIn > 0 ? `afade=t=in:st=0:d=${ffTime(opts.fadeIn)}` : '',
    opts.fadeOut > 0 ? `afade=t=out:st=${ffTime(duration - opts.fadeOut)}:d=${ffTime(opts.fadeOut)}` : '',
  ].filter(Boolean);
  return ffmpeg(
    file,
    format,
    (inp, out) => [
      '-ss', ffTime(opts.start), '-i', inp, '-t', ffTime(duration), '-vn',
      ...(filters.length ? ['-af', filters.join(',')] : []),
      ...FFMPEG_AUDIO_ARGS[format],
      out,
    ],
    ctx
  ).then((data) => toResult(data, `${baseName(file.name)}-trimmed.${format}`, AUDIO_MIME[format]));
}

export function trimAudio(file: File, opts: AudioTrimOptions, ctx: ConvertContext): Promise<ConvertResult> {
  if (!(opts.end > opts.start)) throw new EngineError('INVALID_OPTIONS', 'The end must be after the start.');
  return withFallback(
    ctx,
    () => trimAudioWithMediabunny(file, opts, ctx),
    () => trimAudioWithFfmpeg(file, opts, ctx)
  );
}
