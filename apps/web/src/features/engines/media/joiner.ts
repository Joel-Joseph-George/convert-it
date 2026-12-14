/**
 * Joins decoded audio files end to end for Merge Audio, optionally with an
 * equal-power crossfade, one file at a time: only the tail of the previous
 * file (the crossfade length) is kept between files.
 */
export class CrossfadeJoiner {
  private tail: Float32Array[] | null = null;

  /** @param fade crossfade length in samples (0 for a plain join) */
  constructor(
    readonly channels: number,
    readonly fade: number
  ) {}

  /** Add the next file; returns the audio that is final now. */
  push(planes: readonly Float32Array[]): Float32Array[] {
    const input = this.fit(planes);
    const n = input[0]!.length;
    // A file gives up at most half of itself to each crossfade.
    const hold = Math.min(this.fade, Math.floor(n / 2));
    if (!this.tail) {
      return this.keepTail(input, hold);
    }
    // Never fade longer than half of either side.
    const fade = Math.min(this.tail[0]!.length, Math.floor(n / 2));
    const prevKeep = this.tail[0]!.length - fade;
    const mixed = input.map((ch, c) => {
      const prev = this.tail![c]!;
      const out = new Float32Array(prevKeep + n);
      out.set(prev.subarray(0, prevKeep));
      for (let i = 0; i < fade; i++) {
        const t = (i + 0.5) / fade;
        out[prevKeep + i] = prev[prevKeep + i]! * Math.cos((t * Math.PI) / 2) + ch[i]! * Math.sin((t * Math.PI) / 2);
      }
      out.set(ch.subarray(fade), prevKeep + fade);
      return out;
    });
    return this.keepTail(mixed, hold);
  }

  /** The held-back end of the last file. */
  finish(): Float32Array[] {
    const tail = this.tail ?? Array.from({ length: this.channels }, () => new Float32Array(0));
    this.tail = null;
    return tail;
  }

  /** Mono becomes both channels; extra channels are dropped. */
  private fit(planes: readonly Float32Array[]): Float32Array[] {
    return Array.from({ length: this.channels }, (_, c) => planes[c] ?? planes[planes.length - 1] ?? new Float32Array(0));
  }

  private keepTail(planes: Float32Array[], hold: number): Float32Array[] {
    const n = planes[0]!.length;
    this.tail = planes.map((ch) => ch.slice(n - hold));
    return planes.map((ch) => ch.subarray(0, n - hold));
  }
}

/** Length in seconds of the merged audio. */
export function mergedDuration(durations: readonly number[], crossfade: number): number {
  let total = 0;
  let prev = 0;
  durations.forEach((d, i) => {
    if (i === 0) {
      total = d;
    } else {
      const fade = Math.min(crossfade, prev / 2, d / 2);
      total += d - fade;
    }
    prev = d;
  });
  return total;
}
