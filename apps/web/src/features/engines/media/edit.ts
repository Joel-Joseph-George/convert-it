import type * as MB from 'mediabunny';
import { ensureEncoder, loadMediabunny } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';
import { cancelled, ffmpeg, openInput, runConversion, toResult, withFallback } from './common';
import { applyGain, dbToGain, LoudnessMeter, planNormalise, type NormalisePlan } from './loudness';
import { baseName, extensionOf, sameAudioFormat, videoContainerFor, type AudioOut } from './mediaMath';
import { atempoChain, checkSpeed, concatPlanar, Resampler, TimeStretcher } from './stretch';
import { composeTransform, ffmpegTransformFilter, outputSize, rotatedSize, type TransformOptions } from './transform';
import { AUDIO_CODEC, AUDIO_MIME, audioFor, audioOutput, FFMPEG_AUDIO_ARGS, VIDEO_MIME, videoOutput } from './trim';

/**
 * Remove Audio, Change Speed, Volume and Crop & Rotate Video. Each tries
 * Mediabunny (WebCodecs) first and falls back to ffmpeg.wasm, like Trim and
 * Compress. Video keeps its container (MP4 or WebM); audio files keep their
 * format where the browser can write it.
 */

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi', 'wmv', 'flv', 'mpeg', 'mpg', '3gp']);
export const isVideoName = (name: string): boolean => VIDEO_EXTENSIONS.has(extensionOf(name));

function samplePlanes(sample: MB.AudioSample): Float32Array[] {
  const planes: Float32Array[] = [];
  for (let c = 0; c < sample.numberOfChannels; c++) {
    const plane = new Float32Array(sample.numberOfFrames);
    sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
    planes.push(plane);
  }
  return planes;
}

function planesSample(mb: typeof MB, planes: Float32Array[], sampleRate: number, timestamp: number): MB.AudioSample {
  const frames = planes[0]?.length ?? 0;
  const data = new Float32Array(frames * planes.length);
  planes.forEach((p, c) => data.set(p, c * frames));
  return new mb.AudioSample({ data, format: 'f32-planar', numberOfChannels: planes.length, sampleRate, timestamp });
}

/** Output, MIME and file name for the result, keeping the input's kind. */
function outputFor(mb: typeof MB, file: File, isVideo: boolean, suffix: string) {
  if (isVideo) {
    const container = videoContainerFor(file.name);
    return {
      output: videoOutput(mb, container),
      mime: VIDEO_MIME[container],
      name: `${baseName(file.name)}-${suffix}.${container}`,
      container,
      audioFormat: null,
    };
  }
  const format = sameAudioFormat(file.name);
  return {
    output: audioOutput(mb, format),
    mime: AUDIO_MIME[format],
    name: `${baseName(file.name)}-${suffix}.${format}`,
    container: null,
    audioFormat: format,
  };
}

/** Encoder settings for a re-encoded audio track that goes through `process`. */
async function processedAudio(
  mb: typeof MB,
  output: MB.Output,
  container: 'mp4' | 'webm' | null,
  audioFormat: AudioOut | null,
  track: MB.InputAudioTrack,
  process: NonNullable<MB.ConversionAudioOptions['process']>,
): Promise<MB.ConversionAudioOptions> {
  if (container)
    return audioFor(mb, output.format, container, track, { forceTranscode: true, process, bitrate: 160_000 });
  const codec = AUDIO_CODEC[audioFormat ?? 'mp3'];
  await ensureEncoder(mb, codec);
  const lossy = !['pcm-s16', 'flac'].includes(codec);
  return {
    codec,
    forceTranscode: true,
    process,
    ...(codec === 'opus' ? { sampleRate: 48000 } : {}),
    ...(lossy ? { bitrate: 192_000 } : {}),
  };
}

// ---------------------------------------------------------------- remove audio

export function removeAudio(file: File, ctx: ConvertContext): Promise<ConvertResult> {
  const container = videoContainerFor(file.name);
  const name = `${baseName(file.name)}-no-audio.${container}`;
  return withFallback(
    ctx,
    async () => {
      const mb = await loadMediabunny();
      const input = openInput(mb, file);
      try {
        if (!(await input.canRead())) return null;
        if (!(await input.getPrimaryVideoTrack()))
          throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no video track.`);
        const output = videoOutput(mb, container);
        // No video options: the video packets are copied as they are.
        const buffer = await runConversion(
          mb,
          { input, output, tracks: 'primary', audio: { discard: true } },
          output,
          ['video'],
          ctx,
        );
        return buffer ? toResult(buffer, name, VIDEO_MIME[container]) : null;
      } finally {
        input.dispose();
      }
    },
    async () =>
      toResult(
        await ffmpeg(file, container, (inp, out) => ['-i', inp, '-map', '0:v:0', '-c', 'copy', '-an', out], ctx),
        name,
        VIDEO_MIME[container],
      ),
  );
}

// ---------------------------------------------------------------- speed

export interface SpeedOptions {
  speed: number;
  /** Keep the sound's pitch (time-stretch) instead of speeding it up like a tape. */
  keepPitch: boolean;
}

const speedLabel = (speed: number): string => `${Number(speed.toFixed(2))}x`;

async function speedWithMediabunny(file: File, opts: SpeedOptions, ctx: ConvertContext): Promise<ConvertResult | null> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video && !audio) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no audio or video.`);
    const { output, mime, name, container, audioFormat } = outputFor(mb, file, Boolean(video), speedLabel(opts.speed));
    const speed = opts.speed;

    let audioOptions: MB.ConversionAudioOptions = { discard: true };
    if (audio) {
      const audioEnd = await audio.computeDuration();
      // The decoded end can fall short of the packet end (AAC priming and padding,
      // Opus pre-skip), so the last packet's start marks the final sample too.
      const lastPacket = await new mb.EncodedPacketSink(audio)
        .getPacket(Infinity, { metadataOnly: true })
        .catch(() => null);
      const lastStart = lastPacket?.timestamp ?? Infinity;
      let flushed = false;
      let stretcher: TimeStretcher | Resampler | null = null;
      let rate = 0;
      let channels = 0;
      let written = 0;
      let origin = 0;
      const process = (sample: MB.AudioSample): MB.AudioSample | null => {
        const planes = samplePlanes(sample);
        const last =
          !flushed && (sample.timestamp + sample.duration >= audioEnd - 1e-3 || sample.timestamp >= lastStart - 1e-3);
        if (!stretcher) {
          rate = sample.sampleRate;
          channels = sample.numberOfChannels;
          origin = sample.timestamp / speed;
          stretcher = opts.keepPitch ? new TimeStretcher(channels, rate, speed) : new Resampler(channels, speed);
        }
        sample.close();
        let out = stretcher.push(planes);
        if (last) {
          flushed = true;
          out = concatPlanar([out, stretcher.flush()], channels);
        }
        const frames = out[0]?.length ?? 0;
        if (!frames) return null;
        const result = planesSample(mb, out, rate, origin + written / rate);
        written += frames;
        return result;
      };
      audioOptions = await processedAudio(mb, output, container, audioFormat, audio, process);
    }

    let lastFrame = -Infinity;
    const videoOptions: MB.ConversionVideoOptions = video
      ? {
          forceTranscode: true,
          codec: container === 'webm' ? 'vp9' : 'avc',
          bitrate: mb.QUALITY_HIGH,
          process: (sample) => {
            const t = sample.timestamp / speed;
            // Sped up, keep at most 60 frames a second instead of piling them up.
            if (speed > 1 && t - lastFrame < 1 / 60 - 1e-4) {
              sample.close();
              return null;
            }
            lastFrame = t;
            sample.setTimestamp(t);
            sample.setDuration(sample.duration / speed);
            return sample;
          },
        }
      : { discard: true };

    const buffer = await runConversion(
      mb,
      { input, output, tracks: 'primary', video: videoOptions, audio: audioOptions },
      output,
      [...(video ? (['video'] as const) : []), ...(audio ? (['audio'] as const) : [])],
      ctx,
    );
    return buffer ? toResult(buffer, name, mime) : null;
  } finally {
    input.dispose();
  }
}

/** Audio filter for ffmpeg: atempo keeps the pitch; asetrate shifts it like a tape. */
export function ffmpegSpeedAudioFilter(opts: SpeedOptions): string {
  if (opts.keepPitch) return atempoChain(opts.speed);
  const rate = 48000;
  return `aresample=${rate},asetrate=${Math.round(rate * opts.speed)},aresample=${rate}`;
}

function speedWithFfmpeg(file: File, opts: SpeedOptions, ctx: ConvertContext): Promise<ConvertResult> {
  const isVideo = isVideoName(file.name);
  const audioFilter = ffmpegSpeedAudioFilter(opts);
  if (isVideo) {
    const container = videoContainerFor(file.name);
    return ffmpeg(
      file,
      container,
      (inp, out) => [
        '-i',
        inp,
        '-filter:v',
        `setpts=PTS/${opts.speed}`,
        '-filter:a',
        audioFilter,
        ...(container === 'mp4'
          ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-c:a', 'aac']
          : ['-c:v', 'libvpx', '-crf', '12', '-b:v', '2M', '-c:a', 'libvorbis']),
        out,
      ],
      ctx,
    ).then((data) =>
      toResult(data, `${baseName(file.name)}-${speedLabel(opts.speed)}.${container}`, VIDEO_MIME[container]),
    );
  }
  const format = sameAudioFormat(file.name);
  return ffmpeg(
    file,
    format,
    (inp, out) => ['-i', inp, '-vn', '-filter:a', audioFilter, ...FFMPEG_AUDIO_ARGS[format], out],
    ctx,
  ).then((data) => toResult(data, `${baseName(file.name)}-${speedLabel(opts.speed)}.${format}`, AUDIO_MIME[format]));
}

export function changeSpeed(file: File, opts: SpeedOptions, ctx: ConvertContext): Promise<ConvertResult> {
  try {
    checkSpeed(opts.speed);
  } catch (err) {
    throw new EngineError('INVALID_OPTIONS', (err as Error).message);
  }
  return withFallback(
    ctx,
    () => speedWithMediabunny(file, opts, ctx),
    () => speedWithFfmpeg(file, opts, ctx),
  );
}

// ---------------------------------------------------------------- volume

export interface VolumeOptions {
  mode: 'gain' | 'normalise';
  /** Gain in dB for mode 'gain'. */
  gainDb: number;
  /** Target integrated loudness for mode 'normalise' (LUFS). */
  targetLufs: number;
}

/** Measure integrated loudness and peak of the primary audio track. */
export async function measureLoudness(
  file: File,
  ctx?: ConvertContext,
  progressSpan = 100,
): Promise<{ lufs: number; peak: number } | null> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no sound.`);
    const duration = (await track.computeDuration()) || 1;
    const sink = new mb.AudioSampleSink(track);
    let meter: LoudnessMeter | null = null;
    for await (const sample of sink.samples()) {
      if (ctx?.signal?.aborted) {
        sample.close();
        throw cancelled();
      }
      meter ??= new LoudnessMeter(sample.numberOfChannels, sample.sampleRate);
      meter.push(samplePlanes(sample));
      ctx?.onProgress(
        Math.min(progressSpan, Math.round(((sample.timestamp + sample.duration) / duration) * progressSpan)),
      );
      sample.close();
    }
    return meter ? { lufs: meter.integrated(), peak: meter.peak } : { lufs: -Infinity, peak: 0 };
  } finally {
    input.dispose();
  }
}

async function volumeWithMediabunny(
  file: File,
  opts: VolumeOptions,
  ctx: ConvertContext,
): Promise<ConvertResult | null> {
  let plan: NormalisePlan = { gainDb: opts.gainDb, peakLimited: false };
  let span = { from: 0, to: 100 };
  if (opts.mode === 'normalise') {
    const measured = await measureLoudness(file, ctx, 40);
    if (!measured) return null;
    if (!Number.isFinite(measured.lufs))
      throw new EngineError('CONVERSION_FAILED', `"${file.name}" is silent, so there is nothing to normalise.`);
    plan = planNormalise(measured.lufs, measured.peak, opts.targetLufs);
    span = { from: 40, to: 100 };
  }
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  try {
    if (!(await input.canRead())) return null;
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!audio) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no sound.`);
    const { output, mime, name, container, audioFormat } = outputFor(
      mb,
      file,
      Boolean(video),
      opts.mode === 'normalise' ? 'normalised' : 'volume',
    );
    const gain = dbToGain(plan.gainDb);
    const process = (sample: MB.AudioSample): MB.AudioSample => {
      const planes = samplePlanes(sample);
      planes.forEach((p) => applyGain(p, gain, opts.mode === 'gain'));
      const out = planesSample(mb, planes, sample.sampleRate, sample.timestamp);
      sample.close();
      return out;
    };
    const audioOptions = await processedAudio(mb, output, container, audioFormat, audio, process);
    const buffer = await runConversion(
      mb,
      // The picture is copied untouched.
      { input, output, tracks: 'primary', video: video ? {} : { discard: true }, audio: audioOptions },
      output,
      ['audio'],
      { ...ctx, onProgress: (p) => ctx.onProgress(Math.round(span.from + (p / 100) * (span.to - span.from))) },
    );
    return buffer ? toResult(buffer, name, mime) : null;
  } finally {
    input.dispose();
  }
}

/** ffmpeg filter for the same job: a fixed gain, or EBU R128 loudnorm with a -1 dBTP ceiling. */
export function ffmpegVolumeFilter(opts: VolumeOptions): string {
  return opts.mode === 'normalise'
    ? `loudnorm=I=${opts.targetLufs}:TP=-1:LRA=11`
    : `volume=${opts.gainDb}dB,alimiter=limit=1:level=false`;
}

function volumeWithFfmpeg(file: File, opts: VolumeOptions, ctx: ConvertContext): Promise<ConvertResult> {
  const filter = ffmpegVolumeFilter(opts);
  const suffix = opts.mode === 'normalise' ? 'normalised' : 'volume';
  if (isVideoName(file.name)) {
    const container = videoContainerFor(file.name);
    return ffmpeg(
      file,
      container,
      (inp, out) => [
        '-i',
        inp,
        '-c:v',
        'copy',
        '-af',
        filter,
        ...(container === 'mp4' ? ['-c:a', 'aac', '-b:a', '160k'] : ['-c:a', 'libvorbis', '-b:a', '160k']),
        out,
      ],
      ctx,
    ).then((data) => toResult(data, `${baseName(file.name)}-${suffix}.${container}`, VIDEO_MIME[container]));
  }
  const format = sameAudioFormat(file.name);
  return ffmpeg(
    file,
    format,
    (inp, out) => ['-i', inp, '-vn', '-af', filter, ...FFMPEG_AUDIO_ARGS[format], out],
    ctx,
  ).then((data) => toResult(data, `${baseName(file.name)}-${suffix}.${format}`, AUDIO_MIME[format]));
}

export function adjustVolume(file: File, opts: VolumeOptions, ctx: ConvertContext): Promise<ConvertResult> {
  if (opts.mode === 'gain' && !(Math.abs(opts.gainDb) <= 40))
    throw new EngineError('INVALID_OPTIONS', 'Choose a gain between -40 and +40 dB.');
  if (opts.mode === 'normalise' && !(opts.targetLufs >= -40 && opts.targetLufs <= -5)) {
    throw new EngineError('INVALID_OPTIONS', 'Choose a loudness target between -40 and -5 LUFS.');
  }
  return withFallback(
    ctx,
    () => volumeWithMediabunny(file, opts, ctx),
    () => volumeWithFfmpeg(file, opts, ctx),
  );
}

// ---------------------------------------------------------------- crop, rotate, flip, resize

/**
 * `frameW`/`frameH` are the display size of the source (before our rotation),
 * as probeMedia reports it.
 */
export function transformVideo(
  file: File,
  opts: TransformOptions,
  frame: { width: number; height: number },
  ctx: ConvertContext,
): Promise<ConvertResult> {
  const container = videoContainerFor(file.name);
  const name = `${baseName(file.name)}-edited.${container}`;
  const rotated = rotatedSize(frame.width, frame.height, opts.rotate);
  const size = outputSize(rotated.width, rotated.height, opts);
  return withFallback(
    ctx,
    async () => {
      const mb = await loadMediabunny();
      const input = openInput(mb, file);
      try {
        if (!(await input.canRead())) return null;
        if (!(await input.getPrimaryVideoTrack()))
          throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no video track.`);
        const output = videoOutput(mb, container);
        const { rotate, flip } = composeTransform(opts.rotate, opts.flipH, opts.flipV);
        const buffer = await runConversion(
          mb,
          {
            input,
            output,
            tracks: 'primary',
            video: {
              rotate,
              flip,
              ...(opts.crop ? { crop: opts.crop } : {}),
              width: size.width,
              height: size.height,
              fit: 'fill',
              // Bake the change into the pixels; players ignore rotation metadata too often.
              allowTransformationMetadata: false,
              forceTranscode: true,
              codec: container === 'webm' ? 'vp9' : 'avc',
              bitrate: mb.QUALITY_HIGH,
            },
            audio: (track) => audioFor(mb, output.format, container, track),
          },
          output,
          ['video'],
          ctx,
        );
        return buffer ? toResult(buffer, name, VIDEO_MIME[container]) : null;
      } finally {
        input.dispose();
      }
    },
    async () =>
      toResult(
        await ffmpeg(
          file,
          container,
          (inp, out) => [
            '-i',
            inp,
            '-vf',
            ffmpegTransformFilter(rotated.width, rotated.height, opts),
            ...(container === 'mp4'
              ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-c:a', 'copy']
              : ['-c:v', 'libvpx', '-crf', '12', '-b:v', '2M', '-c:a', 'copy']),
            out,
          ],
          ctx,
        ),
        name,
        VIDEO_MIME[container],
      ),
  );
}
