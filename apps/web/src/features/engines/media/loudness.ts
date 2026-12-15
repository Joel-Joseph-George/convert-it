/**
 * Loudness and gain for the Volume tool.
 *
 * `LoudnessMeter` measures integrated loudness in LUFS as ITU-R BS.1770-4 /
 * EBU R128 define it (K-weighting, 400 ms blocks every 100 ms, absolute gate
 * at -70 LUFS, relative gate 10 LU below), fed chunk by chunk so a long file
 * is never held in memory. It also tracks the sample peak.
 */

export const dbToGain = (db: number): number => Math.pow(10, db / 20);
export const gainToDb = (gain: number): number => 20 * Math.log10(gain);

/** Direct-form I biquad, one state per channel. */
class Biquad {
  private x1: Float64Array;
  private x2: Float64Array;
  private y1: Float64Array;
  private y2: Float64Array;

  constructor(
    private readonly b: [number, number, number],
    private readonly a: [number, number],
    channels: number,
  ) {
    this.x1 = new Float64Array(channels);
    this.x2 = new Float64Array(channels);
    this.y1 = new Float64Array(channels);
    this.y2 = new Float64Array(channels);
  }

  process(c: number, x: number): number {
    const [b0, b1, b2] = this.b;
    const [a1, a2] = this.a;
    const x1 = this.x1[c] ?? 0;
    const y1 = this.y1[c] ?? 0;
    const y = b0 * x + b1 * x1 + b2 * (this.x2[c] ?? 0) - a1 * y1 - a2 * (this.y2[c] ?? 0);
    this.x2[c] = x1;
    this.x1[c] = x;
    this.y2[c] = y1;
    this.y1[c] = y;
    return y;
  }
}

/** The two K-weighting stages for any sample rate (same formulas as libebur128). */
function kWeighting(sampleRate: number, channels: number): [Biquad, Biquad] {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = new Biquad(
    [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
    [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0],
    channels,
  );
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sampleRate);
  a0 = 1 + K / Q + K * K;
  const highpass = new Biquad([1, -2, 1], [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0], channels);
  return [shelf, highpass];
}

export class LoudnessMeter {
  private readonly stages: [Biquad, Biquad];
  /** Samples per 100 ms step. */
  private readonly step: number;
  private stepFill = 0;
  private stepEnergy = 0;
  /** Mean-square energy (summed over channels) of each finished 100 ms step. */
  private readonly steps: number[] = [];
  peak = 0;

  constructor(
    readonly channels: number,
    readonly sampleRate: number,
  ) {
    this.stages = kWeighting(sampleRate, channels);
    this.step = Math.max(1, Math.round(sampleRate / 10));
  }

  push(planes: readonly Float32Array[]): void {
    const n = planes[0]?.length ?? 0;
    const [shelf, hp] = this.stages;
    for (let i = 0; i < n; i++) {
      let energy = 0;
      for (let c = 0; c < this.channels; c++) {
        const x = (planes[c] ?? planes[0])?.[i] ?? 0;
        const ax = Math.abs(x);
        if (ax > this.peak) this.peak = ax;
        const y = hp.process(c, shelf.process(c, x));
        // BS.1770 weights L, R and C by 1 (surround by 1.41); we treat all channels as front.
        energy += y * y;
      }
      this.stepEnergy += energy;
      if (++this.stepFill === this.step) {
        this.steps.push(this.stepEnergy / this.step);
        this.stepEnergy = 0;
        this.stepFill = 0;
      }
    }
  }

  /** Integrated loudness in LUFS; -Infinity for silence or less than 400 ms of audio. */
  integrated(): number {
    const blocks: number[] = [];
    for (let i = 0; i + 4 <= this.steps.length; i++) {
      const s = this.steps;
      blocks.push(((s[i] ?? 0) + (s[i + 1] ?? 0) + (s[i + 2] ?? 0) + (s[i + 3] ?? 0)) / 4);
    }
    const lufs = (z: number): number => -0.691 + 10 * Math.log10(z);
    const absolute = blocks.filter((z) => z > 0 && lufs(z) > -70);
    if (!absolute.length) return -Infinity;
    const relativeGate = lufs(mean(absolute)) - 10;
    const gated = absolute.filter((z) => lufs(z) > relativeGate);
    return gated.length ? lufs(mean(gated)) : -Infinity;
  }
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Highest sample peak we let normalising reach, in dBFS. */
export const PEAK_CEILING_DB = -1;

export interface NormalisePlan {
  /** Gain to apply, in dB. */
  gainDb: number;
  /** True when the gain was lowered so the loudest sample stays under the ceiling. */
  peakLimited: boolean;
}

/**
 * Gain that brings `measuredLufs` to `targetLufs`, lowered if needed so the
 * peak stays at or under `PEAK_CEILING_DB` (no clipping).
 */
export function planNormalise(measuredLufs: number, peak: number, targetLufs: number): NormalisePlan {
  if (!Number.isFinite(measuredLufs) || peak <= 0) return { gainDb: 0, peakLimited: false };
  const wanted = targetLufs - measuredLufs;
  const headroom = PEAK_CEILING_DB - gainToDb(peak);
  if (wanted > headroom) return { gainDb: headroom, peakLimited: true };
  return { gainDb: wanted, peakLimited: false };
}

/** Where the soft limiter starts (-3 dBFS) and the ceiling it never passes (-1 dBFS). */
const KNEE = 10 ** (-3 / 20);
const CEILING = 10 ** (-1 / 20);

/**
 * Multiply in place. With `limit`, samples above -3 dBFS go through a soft
 * knee (tanh) that never passes -1 dBFS, so a big boost rounds its loudest
 * peaks off instead of clipping them square, and a lossy encoder has the same
 * 1 dB of headroom as normalising gets. Without it the result is only kept
 * within ±1 (normalise has already planned the gain below the ceiling).
 */
export function applyGain(plane: Float32Array, gain: number, limit = false): void {
  const span = CEILING - KNEE;
  for (let i = 0; i < plane.length; i++) {
    const v = (plane[i] ?? 0) * gain;
    const a = Math.abs(v);
    if (limit) plane[i] = a <= KNEE ? v : Math.sign(v) * (KNEE + span * Math.tanh((a - KNEE) / span));
    else plane[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
}
