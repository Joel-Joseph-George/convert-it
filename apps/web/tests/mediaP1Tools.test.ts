import { describe, expect, it } from 'vitest';
import {
  applyFades,
  audioBitrateFor,
  capResolution,
  clampRange,
  computePeaks,
  estimateBytes,
  fadeGain,
  formatTime,
  parseTime,
  presetVideoBitrate,
  sameAudioFormat,
  snapToKeyframe,
  spokenTime,
  targetVideoBitrate,
  videoContainerFor,
} from '@/features/engines/media/mediaMath';
import { planCompression, type CompressOptions } from '@/features/engines/media/compress';
import type { MediaInfo } from '@/features/engines/media/common';

describe('time strings', () => {
  it('formats with minutes, and hours only when needed', () => {
    expect(formatTime(0)).toBe('0:00.00');
    expect(formatTime(65.25)).toBe('1:05.25');
    expect(formatTime(3723.5)).toBe('1:02:03.50');
    expect(formatTime(59.999)).toBe('1:00.00');
    expect(formatTime(-3)).toBe('0:00.00');
    expect(formatTime(Number.NaN)).toBe('0:00.00');
  });

  it('parses seconds, m:ss and h:mm:ss', () => {
    expect(parseTime('83.5')).toBe(83.5);
    expect(parseTime('1:23.5')).toBe(83.5);
    expect(parseTime(' 01:02:03 ')).toBe(3723);
    expect(parseTime('1,5')).toBe(1.5);
    expect(parseTime('.5')).toBe(0.5);
  });

  it('rejects text that is not a time', () => {
    for (const bad of ['', 'abc', '1:75', '1:2:3:4', '-1', '1:', ':30', '1.2.3']) expect(parseTime(bad), bad).toBeNull();
  });

  it('round-trips', () => {
    for (const t of [0, 1.5, 61.25, 3599.99, 7322.1]) expect(parseTime(formatTime(t))).toBeCloseTo(t, 2);
  });

  it('speaks times for screen readers', () => {
    expect(spokenTime(1)).toBe('1 second');
    expect(spokenTime(65.25)).toBe('1 minute 5.25 seconds');
  });
});

describe('clampRange', () => {
  it('keeps the range inside the clip with a minimum length', () => {
    expect(clampRange(-1, 20, 10)).toEqual({ start: 0, end: 10 });
    expect(clampRange(5, 5, 10)).toEqual({ start: 5, end: 5.1 });
    const atEnd = clampRange(10, 10, 10);
    expect(atEnd.end).toBe(10);
    expect(atEnd.start).toBeCloseTo(9.9);
  });
});

describe('snapToKeyframe', () => {
  const keys = [0, 2, 4.0005, 6];
  it('picks the last keyframe at or before the time', () => {
    expect(snapToKeyframe(keys, 3.5)).toBe(2);
    expect(snapToKeyframe(keys, 4)).toBe(4.0005); // within rounding
    expect(snapToKeyframe(keys, 100)).toBe(6);
  });
  it('falls back sensibly', () => {
    expect(snapToKeyframe([], 3)).toBe(3);
    expect(snapToKeyframe([1, 2], 0.5)).toBe(1);
  });
});

describe('bitrate maths', () => {
  it('fits video plus audio under the target size', () => {
    const target = 25 * 1024 * 1024;
    const duration = 120;
    const audio = audioBitrateFor((target * 8) / duration);
    const video = targetVideoBitrate(target, duration, audio);
    expect(video).toBeGreaterThan(0);
    expect(estimateBytes(video, audio, duration)).toBeLessThan(target);
  });

  it('goes negative when the target is too small', () => {
    expect(targetVideoBitrate(100_000, 600, 64_000)).toBeLessThan(0);
    expect(targetVideoBitrate(100_000, 0, 0)).toBe(0);
  });

  it('uses less audio when space is tight', () => {
    expect(audioBitrateFor(5_000_000)).toBe(128_000);
    expect(audioBitrateFor(800_000)).toBe(96_000);
    expect(audioBitrateFor(200_000)).toBe(64_000);
  });

  it('scales presets with pixels and never exceeds the source', () => {
    const high = presetVideoBitrate('high', 1920, 1080, 30);
    const small = presetVideoBitrate('small', 1920, 1080, 30);
    expect(high).toBeGreaterThan(small);
    expect(presetVideoBitrate('high', 1920, 1080, 30, 1_000_000)).toBe(850_000);
    expect(presetVideoBitrate('small', 16, 16, 30)).toBe(50_000);
  });
});

describe('capResolution', () => {
  it('caps the shorter side and keeps the aspect ratio', () => {
    expect(capResolution(1920, 1080, 720)).toEqual({ width: 1280, height: 720 });
    expect(capResolution(1080, 1920, 480)).toEqual({ width: 480, height: 854 });
  });
  it('never enlarges and keeps sides even', () => {
    expect(capResolution(640, 360, 1080)).toEqual({ width: 640, height: 360 });
    expect(capResolution(641, 361, null)).toEqual({ width: 642, height: 362 });
  });
});

describe('fades', () => {
  it('ramps in and out linearly', () => {
    expect(fadeGain(0, 10, 2, 2)).toBe(0);
    expect(fadeGain(1, 10, 2, 2)).toBe(0.5);
    expect(fadeGain(5, 10, 2, 2)).toBe(1);
    expect(fadeGain(9, 10, 2, 2)).toBe(0.5);
    expect(fadeGain(10, 10, 2, 2)).toBe(0);
    expect(fadeGain(0, 10, 0, 0)).toBe(1);
  });

  it('applies the envelope to samples with an offset', () => {
    const samples = new Float32Array(10).fill(1);
    // 10 samples at 10 Hz starting 0 s into a 4 s clip with a 1 s fade in.
    applyFades(samples, 10, 0, 4, 1, 0);
    expect(samples[0]).toBe(0);
    expect(samples[5]).toBeCloseTo(0.5);
    expect(samples[9]).toBeCloseTo(0.9);
    const tail = new Float32Array(10).fill(1);
    applyFades(tail, 10, 3, 4, 0, 1);
    expect(tail[0]).toBeCloseTo(1);
    expect(tail[5]).toBeCloseTo(0.5);
  });
});

describe('computePeaks', () => {
  it('keeps the loudest sample of any channel per bucket', () => {
    const left = new Float32Array([0.1, -0.9, 0.2, 0.3]);
    const right = new Float32Array([0.5, 0, 0, -0.4]);
    expect(Array.from(computePeaks([left, right], 2))).toEqual([expect.closeTo(0.9), expect.closeTo(0.4)]);
  });
  it('handles empty input and more buckets than samples', () => {
    expect(computePeaks([], 4)).toEqual(new Float32Array(4));
    expect(computePeaks([new Float32Array([0.5, 0.25])], 4)).toHaveLength(4);
  });
});

describe('formats', () => {
  it('keeps the container where it can', () => {
    expect(videoContainerFor('a.mp4')).toBe('mp4');
    expect(videoContainerFor('a.MOV')).toBe('mp4');
    expect(videoContainerFor('a.webm')).toBe('webm');
    expect(videoContainerFor('a.mkv')).toBe('webm');
    expect(sameAudioFormat('a.wav')).toBe('wav');
    expect(sameAudioFormat('a.aac')).toBe('m4a');
    expect(sameAudioFormat('a.opus')).toBe('ogg');
    expect(sameAudioFormat('a.wma')).toBe('mp3');
  });
});

describe('planCompression', () => {
  const info: MediaInfo = {
    duration: 60,
    hasVideo: true,
    hasAudio: true,
    width: 1920,
    height: 1080,
    fps: 30,
    videoBitrate: 8_000_000,
    audioBitrate: 192_000,
    keyframes: [0],
  };
  const base: CompressOptions = { mode: 'size', targetMB: 25, preset: 'medium', maxResolution: null, dropAudio: false };

  it('estimates under the target size', () => {
    const plan = planCompression(info, base);
    expect(plan.estimatedBytes).toBeLessThan(25 * 1024 * 1024);
    expect(plan.audioBitrate).toBeGreaterThan(0);
    expect(plan.warning).toBeUndefined();
  });

  it('caps the resolution and drops audio', () => {
    const plan = planCompression(info, { ...base, maxResolution: 720, dropAudio: true });
    expect(plan).toMatchObject({ width: 1280, height: 720, audioBitrate: 0 });
  });

  it('warns when the target is impossible', () => {
    expect(planCompression(info, { ...base, targetMB: 0.1 }).warning).toMatch(/too small/);
  });

  it('quality presets get smaller from high to small', () => {
    const sizes = (['high', 'medium', 'small'] as const).map(
      (preset) => planCompression(info, { ...base, mode: 'quality', preset }).estimatedBytes
    );
    expect(sizes[0]).toBeGreaterThan(sizes[1] ?? 0);
    expect(sizes[1]).toBeGreaterThan(sizes[2] ?? 0);
  });
});
