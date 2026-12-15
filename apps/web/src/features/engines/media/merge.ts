import type * as MB from 'mediabunny';
import { ensureEncoder, loadMediabunny } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';
import { cancelled, ffmpeg, toResult } from './common';
import { CrossfadeJoiner } from './joiner';
import { baseName, type AudioOut } from './mediaMath';
import { AUDIO_CODEC, AUDIO_MIME, audioOutput } from './trim';

/**
 * Merge Audio: decode each file with Web Audio (decodeAudioData resamples it
 * to one sample rate), join them in order with an optional equal-power
 * crossfade, and encode the result with Mediabunny. Files are decoded one at
 * a time; a file this browser can't decode is turned into WAV by ffmpeg.wasm
 * first.
 */

export interface MergeOptions {
  /** Seconds of crossfade between files; 0 for a straight join. */
  crossfade: number;
  format: Exclude<AudioOut, 'flac'>;
}

export const MERGE_SAMPLE_RATE = 48000;
/** Encode in chunks of this many frames so the encoder never gets one huge sample. */
const CHUNK = 48000;

async function decode(file: File, ctx: ConvertContext): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, 1, MERGE_SAMPLE_RATE);
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    if (ctx.signal?.aborted) throw cancelled();
    // Formats the browser can't decode (e.g. some AAC or WMA files) go through ffmpeg.wasm.
    const wav = await ffmpeg(
      file,
      'wav',
      (inp, out) => ['-i', inp, '-vn', '-c:a', 'pcm_s16le', '-ar', String(MERGE_SAMPLE_RATE), out],
      {
        onProgress: () => {},
        signal: ctx.signal,
      },
    ).catch(() => {
      throw new EngineError('CONVERSION_FAILED', `This browser could not read the sound in "${file.name}".`);
    });
    const copy = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer;
    return context.decodeAudioData(copy);
  }
}

const bufferPlanes = (buffer: AudioBuffer): Float32Array[] =>
  Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));

export async function mergeAudio(files: File[], opts: MergeOptions, ctx: ConvertContext): Promise<ConvertResult> {
  if (files.length < 2) throw new EngineError('INVALID_OPTIONS', 'Add at least two audio files to merge.');
  if (!(opts.crossfade >= 0 && opts.crossfade <= 30))
    throw new EngineError('INVALID_OPTIONS', 'Choose a crossfade between 0 and 30 seconds.');
  const mb = await loadMediabunny();
  const codec = AUDIO_CODEC[opts.format];
  await ensureEncoder(mb, codec);
  const output = audioOutput(mb, opts.format);
  const lossy = !['pcm-s16', 'flac'].includes(codec);
  const source = new mb.AudioSampleSource({ codec, ...(lossy ? { bitrate: 192_000 } : {}) });
  output.addAudioTrack(source);
  await output.start();

  const channels = 2;
  const joiner = new CrossfadeJoiner(channels, Math.round(opts.crossfade * MERGE_SAMPLE_RATE));
  let written = 0;
  const write = async (planes: Float32Array[]): Promise<void> => {
    const n = planes[0]?.length ?? 0;
    for (let at = 0; at < n; at += CHUNK) {
      if (ctx.signal?.aborted) throw cancelled();
      const len = Math.min(CHUNK, n - at);
      const data = new Float32Array(len * channels);
      for (let c = 0; c < channels; c++)
        data.set((planes[c] ?? planes[0] ?? new Float32Array(n)).subarray(at, at + len), c * len);
      const sample = new mb.AudioSample({
        data,
        format: 'f32-planar',
        numberOfChannels: channels,
        sampleRate: MERGE_SAMPLE_RATE,
        timestamp: written / MERGE_SAMPLE_RATE,
      });
      await source.add(sample);
      sample.close();
      written += len;
    }
  };

  try {
    for (const [i, file] of files.entries()) {
      if (ctx.signal?.aborted) throw cancelled();
      const buffer = await decode(file, ctx);
      await write(joiner.push(bufferPlanes(buffer)));
      ctx.onProgress(Math.round(((i + 1) / files.length) * 95));
    }
    await write(joiner.finish());
    source.close();
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => {});
    throw err;
  }
  const buffer = (output.target as MB.BufferTarget).buffer;
  if (!buffer) throw new EngineError('CONVERSION_FAILED', 'Could not write the merged file.');
  ctx.onProgress(100);
  return toResult(buffer, `${baseName(files[0]?.name ?? 'audio')}-merged.${opts.format}`, AUDIO_MIME[opts.format]);
}
