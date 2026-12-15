import { describe, it, expect } from 'vitest';
import { atempoChain, concatPlanar, Resampler, TimeStretcher } from '@/features/engines/media/stretch';
import { applyGain, dbToGain, gainToDb, LoudnessMeter, planNormalise } from '@/features/engines/media/loudness';
import { CrossfadeJoiner, mergedDuration } from '@/features/engines/media/joiner';
import {
  aspectCrop,
  clampCrop,
  composeTransform,
  ffmpegTransformFilter,
  fitRatio,
  isIdentity,
  normalizeRotation,
  outputSize,
  rotatedSize,
} from '@/features/engines/media/transform';
import {
  captionFilename,
  clockTime,
  formatChapters,
  timestamp,
  toSrt,
  toText,
  toVtt,
} from '@/features/captions/format';
import { evenTimes, frameName, intervalTimes, MAX_FRAMES, sheetLayout } from '@/features/engines/media/frames';
import { pickRecorderMime, recordingName } from '@/tools/media-edit/recorder';
import { MonoDownsampler, WindowCollector } from '@/tools/transcribe/audio';
import { ffmpegSpeedAudioFilter, ffmpegVolumeFilter, isVideoName } from '@/features/engines/media/edit';

const sine = (freq: number, rate: number, seconds: number, amp = 1): Float32Array =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate));

/** Push audio through a streaming processor in uneven chunks, like decoded samples arrive. */
function stream(push: (p: Float32Array[]) => Float32Array[], input: Float32Array, chunk = 1777): Float32Array {
  const out: Float32Array[][] = [];
  for (let at = 0; at < input.length; at += chunk) out.push(push([input.subarray(at, at + chunk)]));
  return concatPlanar(out, 1)[0] ?? new Float32Array(0);
}

/** Dominant frequency from zero crossings. */
function frequency(signal: Float32Array, rate: number): number {
  let crossings = 0;
  for (let i = 1; i < signal.length; i++) if ((signal[i - 1] ?? 0) < 0 && (signal[i] ?? 0) >= 0) crossings++;
  return crossings / (signal.length / rate);
}

const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('TimeStretcher (keep pitch)', () => {
  for (const speed of [0.25, 0.5, 1.5, 2, 4]) {
    it(`${speed}×: length scales by 1/speed and the pitch stays at 440 Hz`, () => {
      const rate = 44100;
      const input = sine(440, rate, 4);
      const s = new TimeStretcher(1, rate, speed);
      const body = stream((p) => s.push(p), input);
      const out = concatPlanar([[body], s.flush()], 1)[0] ?? new Float32Array(0);
      expect(out.length).toBe(Math.round(input.length / speed));
      // Ignore the edges, measure the middle.
      const middle = out.subarray(Math.floor(out.length * 0.2), Math.floor(out.length * 0.8));
      expect(frequency(middle, rate)).toBeGreaterThan(430);
      expect(frequency(middle, rate)).toBeLessThan(450);
      // Loudness is kept (no phasing holes): RMS of a unit sine is ~0.707.
      expect(rms(middle)).toBeGreaterThan(0.6);
      expect(rms(middle)).toBeLessThan(0.8);
    });
  }

  it('1× passes audio through untouched', () => {
    const s = new TimeStretcher(2, 48000, 1);
    const a = sine(100, 48000, 0.1);
    const [l, r] = s.push([a, a]);
    expect(l).toEqual(a);
    expect(r).toEqual(a);
  });

  it('keeps stereo channels separate', () => {
    const rate = 22050;
    const s = new TimeStretcher(2, rate, 2);
    const left = sine(300, rate, 2);
    const right = new Float32Array(left.length);
    const out = s.push([left, right]);
    expect(rms(out[0] ?? new Float32Array(1))).toBeGreaterThan(0.5);
    expect(rms(out[1] ?? new Float32Array(1))).toBe(0);
  });

  it('rejects speeds outside 0.25–4', () => {
    expect(() => new TimeStretcher(1, 44100, 0.1)).toThrow(RangeError);
    expect(() => new TimeStretcher(1, 44100, 5)).toThrow(RangeError);
    expect(() => new TimeStretcher(1, 44100, NaN)).toThrow(RangeError);
  });
});

describe('Resampler (tape speed)', () => {
  it('2× halves the length and doubles the pitch', () => {
    const rate = 44100;
    const r = new Resampler(1, 2);
    const out = stream((p) => r.push(p), sine(440, rate, 2));
    expect(Math.abs(out.length - rate)).toBeLessThan(4);
    expect(frequency(out, rate)).toBeGreaterThan(870);
    expect(frequency(out, rate)).toBeLessThan(890);
  });

  it('0.5× doubles the length and halves the pitch', () => {
    const rate = 44100;
    const r = new Resampler(1, 0.5);
    const out = stream((p) => r.push(p), sine(440, rate, 1));
    expect(Math.abs(out.length - 2 * rate)).toBeLessThan(4);
    expect(frequency(out, rate)).toBeGreaterThan(215);
    expect(frequency(out, rate)).toBeLessThan(225);
  });
});

describe('ffmpeg fallbacks', () => {
  it('chains atempo within 0.5–2 per filter', () => {
    expect(atempoChain(1.5)).toBe('atempo=1.5');
    expect(atempoChain(4)).toBe('atempo=2,atempo=2');
    expect(atempoChain(3)).toBe('atempo=2,atempo=1.5');
    expect(atempoChain(0.25)).toBe('atempo=0.5,atempo=0.5');
    expect(atempoChain(0.75)).toBe('atempo=0.75');
  });

  it('speed and volume filters', () => {
    expect(ffmpegSpeedAudioFilter({ speed: 2, keepPitch: true })).toBe('atempo=2');
    expect(ffmpegSpeedAudioFilter({ speed: 2, keepPitch: false })).toBe(
      'aresample=48000,asetrate=96000,aresample=48000',
    );
    expect(ffmpegVolumeFilter({ mode: 'gain', gainDb: -6, targetLufs: -16 })).toBe(
      'volume=-6dB,alimiter=limit=1:level=false',
    );
    expect(ffmpegVolumeFilter({ mode: 'normalise', gainDb: 0, targetLufs: -23 })).toBe('loudnorm=I=-23:TP=-1:LRA=11');
  });

  it('tells video from audio by extension', () => {
    expect(isVideoName('a.MP4')).toBe(true);
    expect(isVideoName('a.webm')).toBe(true);
    expect(isVideoName('a.mp3')).toBe(false);
  });
});

describe('LoudnessMeter (BS.1770)', () => {
  it('a full-scale 1 kHz sine in one channel is -3.01 LUFS', () => {
    const m = new LoudnessMeter(1, 48000);
    m.push([sine(1000, 48000, 3)]);
    expect(m.integrated()).toBeCloseTo(-3.01, 1);
    expect(m.peak).toBeCloseTo(1, 3);
  });

  it('stereo adds the channels (0 LUFS) and -20 dB lowers it by 20 LU', () => {
    const rate = 44100;
    const loud = new LoudnessMeter(2, rate);
    const a = sine(1000, rate, 3);
    loud.push([a, a]);
    expect(loud.integrated()).toBeCloseTo(0, 1);
    const quiet = new LoudnessMeter(2, rate);
    const b = sine(1000, rate, 3, 0.1);
    quiet.push([b, b]);
    expect(quiet.integrated()).toBeCloseTo(-20, 1);
  });

  it('gates silence out of the average', () => {
    const rate = 48000;
    const m = new LoudnessMeter(1, rate);
    m.push([sine(1000, rate, 2)]);
    m.push([new Float32Array(rate * 10)]);
    // Ungated, 10 s of silence would pull this to about -13.8; only the blocks
    // straddling the end of the tone lower it a little.
    expect(m.integrated()).toBeGreaterThan(-3.6);
    expect(m.integrated()).toBeLessThan(-3.0);
  });

  it('is -Infinity for silence or under 400 ms', () => {
    const m = new LoudnessMeter(1, 48000);
    m.push([new Float32Array(48000)]);
    expect(m.integrated()).toBe(-Infinity);
    const short = new LoudnessMeter(1, 48000);
    short.push([sine(1000, 48000, 0.3)]);
    expect(short.integrated()).toBe(-Infinity);
  });

  it('plans gain to the target, capped so the peak stays at -1 dBFS', () => {
    expect(planNormalise(-20, 0.1, -16)).toEqual({ gainDb: 4, peakLimited: false });
    const capped = planNormalise(-30, 0.5, -14);
    expect(capped.peakLimited).toBe(true);
    expect(capped.gainDb).toBeCloseTo(-1 - gainToDb(0.5), 6);
    expect(planNormalise(-Infinity, 0, -16)).toEqual({ gainDb: 0, peakLimited: false });
    expect(planNormalise(-10, 0.5, -16).gainDb).toBe(-6);
  });

  it('limits gain softly below -1 dBFS, and normalise gain is exact', () => {
    const plane = Float32Array.from([0.2, -0.2, 0.4, -0.4, 0.5, 5]);
    applyGain(plane, dbToGain(6), true);
    // Below the knee (-3 dBFS) the gain is exact.
    expect(plane[0]).toBeCloseTo(0.399, 3);
    expect(plane[1]).toBeCloseTo(-0.399, 3);
    // Above it, peaks keep their sign and order and never pass -1 dBFS.
    const [, , a = 0, b = 0, c = 0, d = 0] = plane;
    expect(a).toBeGreaterThan(0.708);
    expect(b).toBeCloseTo(-a, 6);
    expect(c).toBeGreaterThan(a);
    expect(d).toBeGreaterThanOrEqual(c);
    expect(d).toBeLessThanOrEqual(0.8913);
    const exact = Float32Array.from([0.4, 0.9]);
    applyGain(exact, 2);
    expect(exact[0]).toBeCloseTo(0.8, 6);
    expect(exact[1]).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
  });
});

describe('Resampler flush', () => {
  it.each([0.5, 1.5, 4])('push + flush gives the whole input at %sx', (speed) => {
    const r = new Resampler(1, speed);
    let total = 0;
    for (let k = 0; k < 10; k++) total += r.push([new Float32Array(4800).fill(0.25)])[0]?.length ?? 0;
    const tail = r.flush()[0] ?? new Float32Array(0);
    total += tail.length;
    expect(Math.abs(total - 48000 / speed)).toBeLessThanOrEqual(1);
    expect([...tail].every((v) => v === 0.25)).toBe(true);
    expect(r.flush()[0]?.length).toBe(0);
  });
});

describe('CrossfadeJoiner', () => {
  const ones = (n: number, v = 1): Float32Array => new Float32Array(n).fill(v);
  const join = (parts: Float32Array[], fade: number): Float32Array => {
    const j = new CrossfadeJoiner(1, fade);
    const out = parts.map((p) => j.push([p]));
    out.push(j.finish());
    return concatPlanar(out, 1)[0] ?? new Float32Array(0);
  };

  it('plain join keeps every sample in order', () => {
    const out = join([ones(3, 1), ones(2, 2), ones(4, 3)], 0);
    expect(Array.from(out)).toEqual([1, 1, 1, 2, 2, 3, 3, 3, 3]);
  });

  it('crossfade shortens by the fade and blends equal-power', () => {
    const out = join([ones(100, 1), ones(100, 1)], 20);
    expect(out.length).toBe(180);
    // cos² + sin² = 1, so a constant signal stays near constant in power; the sum peaks at √2 mid-fade.
    const mid = out[90] ?? 0;
    expect(mid).toBeGreaterThan(1.3);
    expect(out[0]).toBe(1);
    expect(out[179]).toBe(1);
  });

  it('short files give up at most half of themselves', () => {
    const out = join([ones(10), ones(10), ones(10)], 100);
    expect(out.length).toBe(mergedDuration([10, 10, 10], 100));
    expect(out.length).toBe(20);
  });

  it('mixes mono into stereo', () => {
    const j = new CrossfadeJoiner(2, 0);
    const [l, r] = j.push([ones(4, 0.5)]);
    expect(Array.from(l ?? [])).toEqual(Array.from(r ?? []));
  });

  it('mergedDuration matches the joiner', () => {
    expect(mergedDuration([60, 30, 45], 5)).toBe(125);
    expect(mergedDuration([60, 30], 0)).toBe(90);
    expect(mergedDuration([4, 30], 5)).toBe(32);
    expect(join([ones(400), ones(300), ones(450)], 50).length).toBe(mergedDuration([400, 300, 450], 50));
  });
});

describe('crop and rotate geometry', () => {
  it('normalises rotation', () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(360)).toBe(0);
  });

  it('turns flips into one rotation and a horizontal flip', () => {
    expect(composeTransform(0, true, false)).toEqual({ rotate: 0, flip: true });
    expect(composeTransform(0, false, true)).toEqual({ rotate: 180, flip: true });
    expect(composeTransform(90, true, true)).toEqual({ rotate: 270, flip: false });
    expect(composeTransform(270, false, false)).toEqual({ rotate: 270, flip: false });
  });

  it('swaps width and height on quarter turns', () => {
    expect(rotatedSize(1920, 1080, 90)).toEqual({ width: 1080, height: 1920 });
    expect(rotatedSize(1920, 1080, 180)).toEqual({ width: 1920, height: 1080 });
  });

  it('keeps crops inside the frame on even pixels', () => {
    expect(clampCrop({ left: -5, top: 3, width: 101, height: 51 }, 640, 360)).toEqual({
      left: 0,
      top: 2,
      width: 100,
      height: 50,
    });
    expect(clampCrop({ left: 600, top: 340, width: 100, height: 100 }, 640, 360)).toEqual({
      left: 540,
      top: 260,
      width: 100,
      height: 100,
    });
    expect(clampCrop({ left: 0, top: 0, width: 2, height: 2 }, 640, 360)).toEqual({
      left: 0,
      top: 0,
      width: 16,
      height: 16,
    });
    expect(clampCrop({ left: 0, top: 0, width: 9999, height: 9999 }, 641, 361)).toEqual({
      left: 0,
      top: 0,
      width: 640,
      height: 360,
    });
  });

  it('aspect presets give the biggest centred crop', () => {
    expect(aspectCrop(1920, 1080, 1)).toEqual({ left: 420, top: 0, width: 1080, height: 1080 });
    const vertical = aspectCrop(1920, 1080, 9 / 16);
    expect(vertical.height).toBe(1080);
    expect(vertical.width).toBe(608);
    expect(vertical.left + vertical.width / 2).toBeCloseTo(960, -1);
    expect(aspectCrop(1080, 1920, 16 / 9)).toEqual({ left: 0, top: 656, width: 1080, height: 608 });
  });

  it('keeps a ratio while resizing', () => {
    const c = fitRatio({ left: 0, top: 0, width: 500, height: 100 }, 1, 640, 360);
    expect(c.width).toBe(c.height);
    expect(fitRatio({ left: 0, top: 0, width: 300, height: 100 }, null, 640, 360)).toEqual({
      left: 0,
      top: 0,
      width: 300,
      height: 100,
    });
  });

  it('works out the output size and the ffmpeg chain', () => {
    const opts = {
      rotate: 90 as const,
      flipH: false,
      flipV: true,
      crop: { left: 0, top: 420, width: 1080, height: 1080 },
      maxShortSide: 720,
    };
    expect(outputSize(1080, 1920, opts)).toEqual({ width: 720, height: 720 });
    expect(ffmpegTransformFilter(1080, 1920, opts)).toBe('transpose=2,hflip,crop=1080:1080:0:420,scale=720:720');
    expect(isIdentity({ rotate: 0, flipH: false, flipV: false, crop: null, maxShortSide: null }, 640, 360)).toBe(true);
    expect(
      isIdentity(
        {
          rotate: 0,
          flipH: false,
          flipV: false,
          crop: { left: 0, top: 0, width: 640, height: 360 },
          maxShortSide: null,
        },
        640,
        360,
      ),
    ).toBe(true);
    expect(isIdentity({ rotate: 0, flipH: true, flipV: false, crop: null, maxShortSide: null }, 640, 360)).toBe(false);
  });
});

describe('caption formats', () => {
  const cues = [
    { start: 0, end: 1.5, text: 'Hello  there' },
    { start: 61.25, end: 63, text: 'General\n\nKenobi --> yes' },
    { start: 4000, end: 4001.0004, text: '   ' },
  ];

  it('timestamps', () => {
    expect(timestamp(3723.4567, ',')).toBe('01:02:03,457');
    expect(timestamp(0, '.')).toBe('00:00:00.000');
    expect(clockTime(65)).toBe('1:05');
    expect(clockTime(3725)).toBe('1:02:05');
  });

  it('SRT numbers cues and drops empty ones', () => {
    expect(toSrt(cues)).toBe(
      '1\n00:00:00,000 --> 00:00:01,500\nHello there\n\n2\n00:01:01,250 --> 00:01:03,000\nGeneral Kenobi → yes\n',
    );
  });

  it('VTT has the header and dot milliseconds', () => {
    expect(toVtt(cues)).toBe(
      'WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello there\n\n00:01:01.250 --> 00:01:03.000\nGeneral Kenobi → yes\n',
    );
  });

  it('TXT starts a paragraph after a pause', () => {
    expect(toText(cues)).toBe('Hello there\n\nGeneral Kenobi --> yes\n');
    expect(
      toText([
        { start: 0, end: 1, text: 'a' },
        { start: 1.5, end: 2, text: 'b' },
      ]),
    ).toBe('a b\n');
    expect(toText([])).toBe('');
  });

  it('fixes cues with no length', () => {
    expect(toSrt([{ start: 5, end: 5, text: 'x' }])).toContain('00:00:05,000 --> 00:00:06,000');
  });

  it('chapters as TXT and SRT', () => {
    const chapters = [
      { start: 0, end: 5, title: 'Intro' },
      { start: 65, end: 120, title: 'Part two' },
    ];
    expect(formatChapters(chapters, 'txt')).toBe('0:00 Intro\n1:05 Part two\n');
    expect(formatChapters(chapters, 'srt')).toContain('2\n00:01:05,000 --> 00:02:00,000\nPart two');
  });

  it('safe file names', () => {
    expect(captionFilename('a/b: "c"?', 'en', 'srt')).toBe('a b c .en.srt'.replace(' .', '.'));
    expect(captionFilename('', '', 'txt')).toBe('captions.txt');
    expect(captionFilename('x'.repeat(200), 'chapters', 'txt')).toHaveLength(80 + '.chapters.txt'.length);
  });
});

describe('frame extractor math', () => {
  it('interval and even times', () => {
    expect(intervalTimes(10, 3)).toEqual([0, 3, 6, 9]);
    expect(intervalTimes(9, 3)).toEqual([0, 3, 6]);
    expect(intervalTimes(10000, 1)).toHaveLength(MAX_FRAMES);
    expect(intervalTimes(0, 1)).toEqual([]);
    expect(evenTimes(10, 4)).toEqual([1.25, 3.75, 6.25, 8.75]);
  });

  it('contact sheet layout', () => {
    const l = sheetLayout(1920, 1080, 3, 2, 320);
    expect(l.cellH).toBe(180);
    expect(l.width).toBe(8 + 3 * 328);
    expect(l.height).toBe(8 + 2 * (180 + 20 + 8));
    expect(l.cells).toHaveLength(6);
    expect(l.cells[4]).toEqual({ x: 8 + 328, y: 8 + 208 });
  });

  it('frame file names', () => {
    expect(frameName('clip.mp4', 65.25, 'png')).toBe('clip-1m05.250s.png');
    expect(frameName('a.b.webm', 0, 'jpg')).toBe('a.b-0m00.000s.jpg');
  });
});

describe('screen recorder', () => {
  it('records the wanted format when supported, else the other one', () => {
    const chrome = (t: string): boolean => t.startsWith('video/webm');
    expect(pickRecorderMime('webm', chrome)).toEqual({ mime: 'video/webm;codecs=vp9,opus', container: 'webm' });
    expect(pickRecorderMime('mp4', chrome)?.container).toBe('webm');
    const safari = (t: string): boolean => t === 'video/mp4';
    expect(pickRecorderMime('webm', safari)).toEqual({ mime: 'video/mp4', container: 'mp4' });
    expect(pickRecorderMime('mp4', () => false)).toBeNull();
  });

  it('names recordings by date', () => {
    expect(recordingName(new Date(2026, 11, 14, 9, 5, 7), 'webm')).toBe('screen-recording-2026-12-14-090507.webm');
  });
});

describe('Whisper audio prep', () => {
  it('downmixes and resamples 48 kHz stereo to 16 kHz mono in a stream', () => {
    const d = new MonoDownsampler(48000);
    const left = sine(440, 48000, 2);
    const right = new Float32Array(left.length);
    const out: Float32Array[] = [];
    for (let at = 0; at < left.length; at += 1000)
      out.push(d.push([left.subarray(at, at + 1000), right.subarray(at, at + 1000)]));
    const mono =
      concatPlanar(
        out.map((o) => [o]),
        1,
      )[0] ?? new Float32Array(0);
    expect(Math.abs(mono.length - 32000)).toBeLessThan(4);
    expect(frequency(mono, 16000)).toBeGreaterThan(430);
    expect(frequency(mono, 16000)).toBeLessThan(450);
    // Half the energy (one silent channel): amplitude about 0.5.
    expect(rms(mono)).toBeGreaterThan(0.3);
    expect(rms(mono)).toBeLessThan(0.37);
  });

  it('upsamples 8 kHz', () => {
    const d = new MonoDownsampler(8000);
    const out = d.push([sine(200, 8000, 1)]);
    expect(Math.abs(out.length - 16000)).toBeLessThan(4);
  });

  it('collects fixed windows and the remainder', () => {
    const c = new WindowCollector(10);
    expect(c.push(new Float32Array(7))).toEqual([]);
    const ready = c.push(Float32Array.from({ length: 15 }, (_, i) => i + 1));
    expect(ready).toHaveLength(2);
    expect(ready[0]?.length).toBe(10);
    expect(Array.from(ready[1] ?? [])).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(Array.from(c.finish() ?? [])).toEqual([14, 15]);
    expect(c.finish()).toBeNull();
  });
});
