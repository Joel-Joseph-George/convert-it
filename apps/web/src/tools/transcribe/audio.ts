/**
 * Audio for Whisper: mono, 16 kHz, Float32, produced in windows of a few
 * minutes so a long recording is never decoded into memory at once.
 */

export const WHISPER_RATE = 16000;
/** Seconds of audio sent to the model at a time (it cuts them into 30 s pieces itself). */
export const WINDOW_SECONDS = 300;

/** Mixes channels to mono and resamples to `outRate`, as a stream. */
export class MonoDownsampler {
  private carry = new Float32Array(0);
  /** Position of the next output sample in `carry`, in input samples. */
  private position = 0;
  private readonly ratio: number;

  constructor(
    readonly inRate: number,
    readonly outRate = WHISPER_RATE,
  ) {
    this.ratio = inRate / outRate;
  }

  push(planes: readonly Float32Array[]): Float32Array {
    const n = planes[0]?.length ?? 0;
    const joined = new Float32Array(this.carry.length + n);
    joined.set(this.carry);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (const p of planes) sum += p[i] ?? 0;
      joined[this.carry.length + i] = sum / planes.length;
    }
    const half = this.ratio / 2;
    const out: number[] = [];
    let pos = this.position;
    if (this.ratio > 1) {
      // Downsampling: average the input samples each output sample covers (a box filter against aliasing).
      while (pos + half < joined.length) {
        const from = Math.max(0, Math.floor(pos - half));
        const to = Math.min(joined.length, Math.ceil(pos + half));
        let sum = 0;
        for (let i = from; i < to; i++) sum += joined[i] ?? 0;
        out.push(sum / Math.max(1, to - from));
        pos += this.ratio;
      }
    } else {
      while (pos + 1 < joined.length) {
        const k = Math.floor(pos);
        const a = joined[k] ?? 0;
        out.push(a + ((joined[k + 1] ?? 0) - a) * (pos - k));
        pos += this.ratio;
      }
    }
    const keepFrom = Math.max(0, Math.floor(pos - half) - 1);
    this.carry = joined.slice(keepFrom);
    this.position = pos - keepFrom;
    return Float32Array.from(out);
  }
}

/** Collects resampled audio and hands out full windows. */
export class WindowCollector {
  private parts: Float32Array[] = [];
  private length = 0;
  /** Seconds already handed out. */
  offset = 0;

  constructor(private readonly size = WINDOW_SECONDS * WHISPER_RATE) {}

  push(audio: Float32Array): Float32Array[] {
    this.parts.push(audio);
    this.length += audio.length;
    const ready: Float32Array[] = [];
    while (this.length >= this.size) ready.push(this.take(this.size));
    return ready;
  }

  /** Whatever is left once the input has ended. */
  finish(): Float32Array | null {
    return this.length ? this.take(this.length) : null;
  }

  private take(count: number): Float32Array {
    const out = new Float32Array(count);
    let filled = 0;
    while (filled < count) {
      const part = this.parts[0];
      if (!part) break;
      const use = Math.min(part.length, count - filled);
      out.set(part.subarray(0, use), filled);
      filled += use;
      if (use === part.length) this.parts.shift();
      else this.parts[0] = part.subarray(use);
    }
    this.length -= count;
    return out;
  }
}

/**
 * Decode `file`'s sound and call `onWindow` with each window of 16 kHz mono
 * audio and its start time. Mediabunny streams the decode; files it can't
 * open are decoded whole with Web Audio instead.
 */
export async function decodeForWhisper(
  file: File,
  onWindow: (audio: Float32Array, startSeconds: number) => Promise<void>,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<number> {
  const { loadMediabunny } = await import('@/features/engines/mediaEngine');
  const { openInput } = await import('@/features/engines/media/common');
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  const collector = new WindowCollector();
  let sent = 0;
  const emit = async (audio: Float32Array): Promise<void> => {
    const start = sent / WHISPER_RATE;
    sent += audio.length;
    await onWindow(audio, start);
  };
  try {
    const track = (await input.canRead()) ? await input.getPrimaryAudioTrack() : null;
    if (track && (await track.canDecode())) {
      const duration = (await track.computeDuration()) || 1;
      const sink = new mb.AudioSampleSink(track);
      let down: MonoDownsampler | null = null;
      for await (const sample of sink.samples()) {
        if (signal?.aborted) {
          sample.close();
          throw new DOMException('Cancelled', 'AbortError');
        }
        down ??= new MonoDownsampler(sample.sampleRate);
        const planes: Float32Array[] = [];
        for (let c = 0; c < sample.numberOfChannels; c++) {
          const plane = new Float32Array(sample.numberOfFrames);
          sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
          planes.push(plane);
        }
        onProgress(Math.min(1, (sample.timestamp + sample.duration) / duration));
        sample.close();
        for (const w of collector.push(down.push(planes))) await emit(w);
      }
      const rest = collector.finish();
      if (rest) await emit(rest);
      return sent / WHISPER_RATE;
    }
    if ((await input.canRead()) && !(await input.getPrimaryAudioTrack()))
      throw new Error(`"${file.name}" has no sound to transcribe.`);
  } finally {
    input.dispose();
  }
  // Fallback: Web Audio decodes and resamples the whole file in one go.
  const context = new OfflineAudioContext(1, 1, WHISPER_RATE);
  const buffer = await context.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw new Error(`This browser cannot read the sound in "${file.name}". Convert it to MP3 or WAV first.`);
  });
  const planes = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const mono = new MonoDownsampler(WHISPER_RATE).push(planes);
  onProgress(1);
  for (const w of collector.push(mono)) await emit(w);
  const rest = collector.finish();
  if (rest) await emit(rest);
  return sent / WHISPER_RATE;
}
