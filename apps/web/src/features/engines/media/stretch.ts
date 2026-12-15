/**
 * Speed changes for audio, sample by sample, as streams: the converters feed
 * decoded chunks in and encode whatever comes out, so long files never sit in
 * memory whole.
 *
 * - `TimeStretcher` keeps the pitch (WSOLA: overlap-add of windowed frames,
 *   each shifted a few milliseconds to line up with the previous one, so the
 *   waveform continues smoothly instead of phasing).
 * - `Resampler` plays the audio faster or slower like a tape, so the pitch
 *   moves with the speed.
 *
 * Both take and return planar Float32 data (one array per channel).
 */

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

export function checkSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed < MIN_SPEED || speed > MAX_SPEED) {
    throw new RangeError(`Speed must be between ${MIN_SPEED}× and ${MAX_SPEED}×.`);
  }
  return speed;
}

/** A growable per-channel sample queue with a moving start. */
class PlanarQueue {
  private data: Float32Array[];
  /** Number of valid samples in each channel array. */
  length = 0;

  constructor(readonly channels: number) {
    this.data = Array.from({ length: channels }, () => new Float32Array(4096));
  }

  push(planes: readonly Float32Array[]): void {
    const n = planes[0]?.length ?? 0;
    const capacity = this.data[0]?.length ?? 0;
    if (this.length + n > capacity) {
      const size = Math.max(this.length + n, capacity * 2);
      this.data = this.data.map((old) => {
        const grown = new Float32Array(size);
        grown.set(old.subarray(0, this.length));
        return grown;
      });
    }
    const fallback = planes[0] ?? new Float32Array(n);
    this.data.forEach((ch, c) => ch.set(planes[c] ?? fallback, this.length));
    this.length += n;
  }

  /** Drop the first `n` samples. */
  shift(n: number): void {
    if (n <= 0) return;
    n = Math.min(n, this.length);
    for (const ch of this.data) ch.copyWithin(0, n, this.length);
    this.length -= n;
  }

  channel(c: number): Float32Array {
    return this.data[c] ?? new Float32Array(0);
  }
}

/** Pitch-preserving time stretch (WSOLA). `speed` 2 halves the duration. */
export class TimeStretcher {
  readonly frame: number;
  private readonly synthesisHop: number;
  private readonly analysisHop: number;
  private readonly tolerance: number;
  private readonly window: Float32Array;
  private readonly input: PlanarQueue;
  /** Second half of the last windowed frame, waiting to be added to the next one. */
  private readonly overlap: Float32Array[];
  /** Where the next frame should ideally start, in input samples from the queue start. */
  private ideal = 0;
  /** Start of the last frame taken (can go negative after the queue is trimmed). */
  private previous = 0;
  private started = false;
  private readonly passthrough: boolean;
  private received = 0;
  private emitted = 0;

  constructor(
    readonly channels: number,
    readonly sampleRate: number,
    readonly speed: number,
  ) {
    checkSpeed(speed);
    this.passthrough = Math.abs(speed - 1) < 1e-6;
    // 40 ms frames, half overlapped; frames may slide by up to 10 ms to line up.
    this.frame = Math.max(64, 2 * Math.round((sampleRate * 0.04) / 2));
    this.synthesisHop = this.frame / 2;
    this.analysisHop = this.synthesisHop * speed;
    this.tolerance = Math.max(8, Math.round(sampleRate * 0.01));
    this.window = new Float32Array(this.frame);
    // Periodic Hann: two half-overlapped windows add up to exactly 1.
    for (let i = 0; i < this.frame; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.frame);
    this.input = new PlanarQueue(channels);
    this.overlap = Array.from({ length: channels }, () => new Float32Array(this.synthesisHop));
  }

  /** Feed samples; returns whatever output is ready (may be empty). */
  push(planes: readonly Float32Array[]): Float32Array[] {
    if (this.passthrough) return planes.map((p) => p.slice());
    this.received += planes[0]?.length ?? 0;
    return this.drain(planes);
  }

  private drain(planes: readonly Float32Array[]): Float32Array[] {
    this.input.push(planes);
    const out: Float32Array[][] = [];
    for (;;) {
      const chunk = this.step();
      if (!chunk) break;
      out.push(chunk);
    }
    const result = concatPlanar(out, this.channels);
    this.emitted += result[0]?.length ?? 0;
    return result;
  }

  /** The audio still held back once the input has ended (the last half frame). */
  flush(): Float32Array[] {
    if (this.passthrough) return Array.from({ length: this.channels }, () => new Float32Array(0));
    // Pad with silence so the last real samples make it through a full frame.
    const pad = Array.from(
      { length: this.channels },
      () => new Float32Array(Math.ceil((this.frame * 2 + this.tolerance * 2) * Math.max(1, this.speed))),
    );
    const before = this.emitted;
    const tail = this.drain(pad);
    const all = concatPlanar([tail, this.overlap.map((o) => o.slice())], this.channels);
    this.overlap.forEach((o) => o.fill(0));
    // Keep exactly as much as the input's length at this speed (the rest is padding).
    const wanted = Math.max(0, Math.round(this.received / this.speed) - before);
    this.emitted = before + Math.min(wanted, all[0]?.length ?? 0);
    return all.map((ch) => ch.slice(0, wanted));
  }

  /** Take one frame if enough input is buffered; returns `synthesisHop` finished samples. */
  private step(): Float32Array[] | null {
    const n = this.frame;
    const ideal = Math.round(this.ideal);
    const lo = Math.max(0, ideal - this.tolerance);
    const hi = ideal + this.tolerance;
    const natural = this.started ? this.previous + this.synthesisHop : -1;
    const needed = Math.max(hi + n, natural + n);
    if (this.input.length < needed) return null;

    const start = this.started ? this.bestOffset(lo, hi, natural) : ideal;
    const hop = this.synthesisHop;
    const ready: Float32Array[] = [];
    for (let c = 0; c < this.channels; c++) {
      const src = this.input.channel(c);
      const ov = this.overlap[c] ?? new Float32Array(hop);
      const finished = new Float32Array(hop);
      // The very first frame is not faded in: nothing came before it.
      const first = !this.started;
      for (let i = 0; i < hop; i++) {
        const x = src[start + i] ?? 0;
        finished[i] = first ? x : (ov[i] ?? 0) + x * (this.window[i] ?? 0);
      }
      for (let i = 0; i < hop; i++) ov[i] = (src[start + hop + i] ?? 0) * (this.window[hop + i] ?? 0);
      ready.push(finished);
    }
    this.previous = start;
    this.started = true;
    this.ideal += this.analysisHop;

    // Drop input nothing will look at again.
    const keep = Math.min(Math.round(this.ideal) - this.tolerance, this.previous + hop) - 1;
    if (keep > 0) {
      this.input.shift(keep);
      this.ideal -= keep;
      this.previous -= keep;
    }
    return ready;
  }

  /** The start in [lo, hi] whose frame best matches how the previous frame would have continued. */
  private bestOffset(lo: number, hi: number, natural: number): number {
    // Correlate a mono mix, every 4th sample and every 2nd offset: plenty for
    // alignment and about 8× cheaper than the full search.
    const len = this.synthesisHop;
    let best = lo;
    let bestScore = -Infinity;
    for (let s = lo; s <= hi; s += 2) {
      let score = 0;
      for (let c = 0; c < this.channels; c++) {
        const src = this.input.channel(c);
        for (let i = 0; i < len; i += 4) score += (src[s + i] ?? 0) * (src[natural + i] ?? 0);
      }
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }
}

/** Speed change by resampling (pitch follows speed), linear interpolation. */
export class Resampler {
  private carry: Float32Array[];
  /** Read position in the carried input, in samples. */
  private position = 0;

  constructor(
    readonly channels: number,
    readonly speed: number,
  ) {
    checkSpeed(speed);
    this.carry = Array.from({ length: channels }, () => new Float32Array(0));
  }

  push(planes: readonly Float32Array[]): Float32Array[] {
    const joined = this.carry.map((old, c) => {
      const next = planes[c] ?? planes[0] ?? new Float32Array(0);
      const all = new Float32Array(old.length + next.length);
      all.set(old);
      all.set(next, old.length);
      return all;
    });
    const available = joined[0]?.length ?? 0;
    const count = Math.max(0, Math.ceil((available - 1 - this.position) / this.speed));
    const out = joined.map(() => new Float32Array(count));
    let pos = this.position;
    for (let i = 0; i < count; i++, pos += this.speed) {
      const k = Math.floor(pos);
      const frac = pos - k;
      for (let c = 0; c < this.channels; c++) {
        const ch = joined[c];
        const target = out[c];
        if (!ch || !target) continue;
        const a = ch[k] ?? 0;
        target[i] = a + ((ch[k + 1] ?? 0) - a) * frac;
      }
    }
    const consumed = Math.floor(pos);
    this.carry = joined.map((ch) => ch.slice(consumed));
    this.position = pos - consumed;
    return out;
  }

  /** The last input sample(s) that push() keeps for interpolation, held flat. */
  flush(): Float32Array[] {
    const available = this.carry[0]?.length ?? 0;
    const count = Math.max(0, Math.ceil((available - this.position) / this.speed));
    const out = this.carry.map((ch) => {
      const target = new Float32Array(count);
      for (let i = 0; i < count; i++)
        target[i] = ch[Math.min(available - 1, Math.floor(this.position + i * this.speed))] ?? 0;
      return target;
    });
    this.carry = this.carry.map(() => new Float32Array(0));
    this.position = 0;
    return out;
  }
}

/** Join planar chunks end to end. */
export function concatPlanar(chunks: readonly (readonly Float32Array[])[], channels: number): Float32Array[] {
  const total = chunks.reduce((sum, ch) => sum + (ch[0]?.length ?? 0), 0);
  const out = Array.from({ length: channels }, () => new Float32Array(total));
  let offset = 0;
  for (const chunk of chunks) {
    const n = chunk[0]?.length ?? 0;
    out.forEach((ch, c) => {
      const src = chunk[c] ?? chunk[0];
      if (src) ch.set(src, offset);
    });
    offset += n;
  }
  return out;
}

/** ffmpeg `atempo` only takes 0.5–2 per filter, so longer changes are chained. */
export function atempoChain(speed: number): string {
  checkSpeed(speed);
  const parts: string[] = [];
  let rest = speed;
  while (rest > 2) {
    parts.push('atempo=2');
    rest /= 2;
  }
  while (rest < 0.5) {
    parts.push('atempo=0.5');
    rest /= 0.5;
  }
  parts.push(`atempo=${Number(rest.toFixed(6))}`);
  return parts.join(',');
}
