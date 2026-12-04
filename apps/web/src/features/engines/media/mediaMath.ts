/**
 * Pure helpers for the trim and compress tools: time strings, keyframe
 * snapping, bitrate maths, fades and waveform peaks. No browser APIs, so the
 * unit tests can cover them directly.
 */

/** "1:05.25" for 65.25 s; hours appear only when needed ("1:02:03.50"). */
export function formatTime(seconds: number, decimals = 2): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const factor = 10 ** decimals;
  const total = Math.round(safe * factor) / factor;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total - h * 3600 - m * 60;
  const sec = s.toFixed(decimals).padStart(decimals > 0 ? decimals + 3 : 2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Spoken form for screen readers: "1 minute 5.25 seconds". */
export function spokenTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 100) / 100);
  const m = Math.floor(total / 60);
  const s = Math.round((total - m * 60) * 100) / 100;
  const sec = `${s} second${s === 1 ? '' : 's'}`;
  return m > 0 ? `${m} minute${m === 1 ? '' : 's'} ${sec}` : sec;
}

/**
 * Read a time typed by a person: "83.5", "1:23.5", "01:02:03", "1,5".
 * Returns null when it isn't a valid time.
 */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':');
  if (parts.length === 0 || parts.length > 3) return null;
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    const last = i === parts.length - 1;
    if (!(last ? /^\d+(\.\d+)?$|^\.\d+$/ : /^\d+$/).test(part)) return null;
    const value = Number(part);
    // Minutes and seconds after the first field stay under 60.
    if (i > 0 && value >= 60) return null;
    total = total * 60 + value;
  }
  return total;
}

/** Keep a start/end pair inside [0, duration] with at least `minLength` between them. */
export function clampRange(start: number, end: number, duration: number, minLength = 0.1): { start: number; end: number } {
  const min = Math.min(minLength, duration);
  let s = Math.min(Math.max(0, start), duration);
  let e = Math.min(Math.max(0, end), duration);
  if (e - s < min) {
    if (s + min <= duration) e = s + min;
    else {
      e = duration;
      s = duration - min;
    }
  }
  return { start: s, end: e };
}

/**
 * The keyframe a copy-only cut really starts at: the last keyframe at or
 * before `time` (small rounding allowed). Returns `time` when no keyframes are known.
 */
export function snapToKeyframe(keyframes: readonly number[], time: number, epsilon = 1e-3): number {
  if (keyframes.length === 0) return time;
  let best: number | undefined;
  for (const k of keyframes) {
    if (k <= time + epsilon && (best === undefined || k > best)) best = k;
  }
  return best ?? Math.min(...keyframes);
}

/** Share of a target file size taken by the container (headers, indexes, padding). */
export const CONTAINER_OVERHEAD = 0.04;
/** Encoders overshoot a little; aim this much lower so the file stays under the target. */
export const TARGET_SAFETY = 0.92;

/** Audio bitrate (bits/s) that suits a total bitrate budget: less sound when space is tight. */
export function audioBitrateFor(totalBitrate: number): number {
  if (totalBitrate >= 1_500_000) return 128_000;
  if (totalBitrate >= 500_000) return 96_000;
  return 64_000;
}

/**
 * Video bitrate (bits/s) that brings a file of `duration` seconds under
 * `targetBytes`, given the audio bitrate. May be zero or negative when the
 * target is too small for the length.
 */
export function targetVideoBitrate(targetBytes: number, duration: number, audioBitrate: number): number {
  if (!(duration > 0)) return 0;
  const totalBits = targetBytes * 8 * (1 - CONTAINER_OVERHEAD) * TARGET_SAFETY;
  return Math.floor(totalBits / duration - audioBitrate);
}

/** Lowest video bitrate that still gives a watchable picture. */
export const MIN_VIDEO_BITRATE = 50_000;

export type QualityPreset = 'high' | 'medium' | 'small';

/** Bits per pixel per frame for each preset (H.264-like; VP9 looks a little better at the same rate). */
const BITS_PER_PIXEL: Record<QualityPreset, number> = { high: 0.1, medium: 0.06, small: 0.035 };

/**
 * Video bitrate for a quality preset at the output size and frame rate, never
 * above 85% of the source's own bitrate (re-encoding can't add detail).
 */
export function presetVideoBitrate(
  preset: QualityPreset,
  width: number,
  height: number,
  fps: number,
  sourceBitrate?: number
): number {
  const frameRate = fps > 0 && Number.isFinite(fps) ? Math.min(fps, 60) : 30;
  const wanted = Math.round(BITS_PER_PIXEL[preset] * width * height * frameRate);
  const cap = sourceBitrate && sourceBitrate > 0 ? Math.round(sourceBitrate * 0.85) : Infinity;
  return Math.max(MIN_VIDEO_BITRATE, Math.min(wanted, cap));
}

/** Expected file size in bytes for the given bitrates (bits/s) and duration, with container overhead. */
export function estimateBytes(videoBitrate: number, audioBitrate: number, duration: number): number {
  return Math.round(((videoBitrate + audioBitrate) * duration) / 8 / (1 - CONTAINER_OVERHEAD));
}

const even = (n: number): number => Math.max(2, 2 * Math.round(n / 2));

/**
 * Output size with the shorter side capped at `cap` pixels (720 for "720p",
 * also for portrait video), keeping the aspect ratio. Never enlarges. Both
 * sides are even, as H.264 and VP9 encoders want.
 */
export function capResolution(width: number, height: number, cap: number | null): { width: number; height: number } {
  const short = Math.min(width, height);
  if (!cap || short <= cap) return { width: even(width), height: even(height) };
  const scale = cap / short;
  return { width: even(width * scale), height: even(height * scale) };
}

/** Linear fade gain (0..1) at `t` seconds into a clip of `duration` seconds. */
export function fadeGain(t: number, duration: number, fadeIn: number, fadeOut: number): number {
  let gain = 1;
  if (fadeIn > 0 && t < fadeIn) gain = Math.min(gain, Math.max(0, t / fadeIn));
  if (fadeOut > 0 && t > duration - fadeOut) gain = Math.min(gain, Math.max(0, (duration - t) / fadeOut));
  return gain;
}

/**
 * Apply fades in place to one channel of samples that start `offset`
 * seconds into the clip.
 */
export function applyFades(
  samples: Float32Array,
  sampleRate: number,
  offset: number,
  duration: number,
  fadeIn: number,
  fadeOut: number
): void {
  if (fadeIn <= 0 && fadeOut <= 0) return;
  for (let i = 0; i < samples.length; i++) {
    const t = offset + i / sampleRate;
    if (t >= fadeIn && t <= duration - fadeOut) continue;
    samples[i] = (samples[i] ?? 0) * fadeGain(t, duration, fadeIn, fadeOut);
  }
}

/**
 * Reduce decoded audio to `buckets` peak values (0..1, loudest sample of any
 * channel in each slice) for drawing a waveform.
 */
export function computePeaks(channels: readonly Float32Array[], buckets: number): Float32Array {
  const peaks = new Float32Array(Math.max(0, buckets));
  const length = channels[0]?.length ?? 0;
  if (length === 0 || buckets <= 0) return peaks;
  const size = length / buckets;
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * size);
    const to = Math.max(from + 1, Math.min(length, Math.floor((b + 1) * size)));
    let max = 0;
    for (const data of channels) {
      for (let i = from; i < to; i++) {
        const v = Math.abs(data[i] ?? 0);
        if (v > max) max = v;
      }
    }
    peaks[b] = Math.min(1, max);
  }
  return peaks;
}

/** "12.3 MB" style sizes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}

/** File name without its extension. */
export const baseName = (name: string): string => name.substring(0, name.lastIndexOf('.')) || name;

/** Lower-case extension of a file name, or '' when it has none. */
export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

export type VideoContainer = 'mp4' | 'webm';

/** Output container that keeps the input's: MP4 family stays MP4, WebM/MKV stays WebM, the rest become MP4. */
export function videoContainerFor(name: string): VideoContainer {
  return ['webm', 'mkv'].includes(extensionOf(name)) ? 'webm' : 'mp4';
}

export type AudioOut = 'mp3' | 'wav' | 'm4a' | 'flac' | 'ogg';

/** Audio format for "same as input". Formats browsers can't write become MP3. */
export function sameAudioFormat(name: string): AudioOut {
  const ext = extensionOf(name);
  if (ext === 'wav' || ext === 'flac' || ext === 'mp3') return ext;
  if (['m4a', 'aac', 'mp4', 'alac'].includes(ext)) return 'm4a';
  if (['ogg', 'oga', 'opus', 'webm'].includes(ext)) return 'ogg';
  return 'mp3';
}
