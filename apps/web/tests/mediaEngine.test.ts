import { beforeEach, describe, expect, it, vi } from 'vitest';
import { frameTimes, gifSize } from '@/features/engines/gifEncoder';

/** What the fake Mediabunny does on the next conversion. */
const fake = {
  canRead: true,
  hasAudio: true,
  hasVideo: true,
  canEncode: true,
  isValid: true,
  discarded: [] as { reason: string; track: { type: string } }[],
  execute: (async () => {}) as (conversion: { onProgress?: (p: number) => void }) => Promise<void>,
  initOptions: null as unknown as Record<string, unknown>,
  cancelled: false,
};
const registered: string[] = [];

vi.mock('mediabunny', () => {
  class Input {
    canRead = async () => fake.canRead;
    getPrimaryAudioTrack = async () => (fake.hasAudio ? {} : null);
    getPrimaryVideoTrack = async () => (fake.hasVideo ? {} : null);
    dispose() {}
  }
  class Output {
    target = { buffer: new Uint8Array([1, 2, 3]).buffer };
  }
  /** Stand-in for every output format and source/target class; the engine only constructs them. */
  function Format() {}
  return {
    Input,
    Output,
    BlobSource: Format,
    BufferTarget: Format,
    ALL_FORMATS: [],
    Mp3OutputFormat: Format,
    WavOutputFormat: Format,
    AdtsOutputFormat: Format,
    FlacOutputFormat: Format,
    OggOutputFormat: Format,
    Mp4OutputFormat: Format,
    WebMOutputFormat: Format,
    QUALITY_VERY_HIGH: 'very-high',
    QUALITY_HIGH: 'high',
    QUALITY_MEDIUM: 'medium',
    canEncodeAudio: async () => fake.canEncode,
    Conversion: {
      init: async (options: Record<string, unknown>) => {
        fake.initOptions = options;
        const conversion = {
          isValid: fake.isValid,
          discardedTracks: fake.discarded,
          onProgress: undefined as ((p: number) => void) | undefined,
          execute: () => fake.execute(conversion),
          cancel: async () => {
            fake.cancelled = true;
          },
        };
        return conversion;
      },
    },
  };
});
vi.mock('@mediabunny/mp3-encoder', () => ({ registerMp3Encoder: () => registered.push('mp3') }));
vi.mock('@mediabunny/flac-encoder', () => ({ registerFlacEncoder: () => registered.push('flac') }));
vi.mock('@mediabunny/aac-encoder', () => ({ registerAacEncoder: () => registered.push('aac') }));

const ffmpegRuns: string[] = [];
vi.mock('@/features/engines/ffmpegEngine', () => {
  const engine = (id: string) => ({
    id,
    run: async (files: File[], _o: unknown, format: string) => {
      ffmpegRuns.push(`${id}:${files[0]?.name}:${format}`);
      const blob = new Blob(['ff'], { type: 'audio/mpeg' });
      return [{ filename: `ffmpeg.${format}`, blob, mime: blob.type, sizeBytes: blob.size }];
    },
  });
  return { ffmpegAudioEngine: engine('ffmpeg-audio'), ffmpegVideoEngine: engine('ffmpeg-video') };
});

async function engines() {
  vi.resetModules();
  return import('@/features/engines/mediaEngine');
}

const song = new File(['x'], 'song.wav', { type: 'audio/wav' });
const ctx = (signal?: AbortSignal) => ({ onProgress: vi.fn(), signal });

beforeEach(() => {
  Object.assign(fake, { canRead: true, hasAudio: true, hasVideo: true, canEncode: true, isValid: true, discarded: [], cancelled: false, execute: async () => {} });
  registered.length = 0;
  ffmpegRuns.length = 0;
  localStorage.clear();
});

describe('mediaAudioEngine', () => {
  it('converts with Mediabunny and names the result after the input', async () => {
    const { mediaAudioEngine } = await engines();
    const [result] = await mediaAudioEngine.run([song], { bitrate: '192', channels: 'mono' }, 'mp3', ctx());
    expect(result).toMatchObject({ filename: 'song.mp3', mime: 'audio/mpeg', sizeBytes: 3 });
    expect(fake.initOptions.audio).toMatchObject({ codec: 'mp3', bitrate: 192_000, numberOfChannels: 1 });
    expect(fake.initOptions.video).toEqual({ discard: true });
    expect(ffmpegRuns).toEqual([]);
  });

  it('loads the MP3 encoder add-on only when the browser has no MP3 encoder', async () => {
    fake.canEncode = false;
    const { mediaAudioEngine } = await engines();
    await mediaAudioEngine.run([song], {}, 'mp3', ctx());
    expect(registered).toEqual(['mp3']);
  });

  it('writes Ogg as Opus at 48 kHz', async () => {
    const { mediaAudioEngine } = await engines();
    await mediaAudioEngine.run([song], {}, 'ogg', ctx());
    expect(fake.initOptions.audio).toMatchObject({ codec: 'opus', sampleRate: 48000 });
  });

  it('falls back to ffmpeg.wasm for files the browser cannot read', async () => {
    fake.canRead = false;
    const { mediaAudioEngine } = await engines();
    const [result] = await mediaAudioEngine.run([new File(['x'], 'old.wma')], {}, 'mp3', ctx());
    expect(ffmpegRuns).toEqual(['ffmpeg-audio:old.wma:mp3']);
    expect(result?.filename).toBe('ffmpeg.mp3');
  });

  it('falls back when the browser cannot encode the target', async () => {
    fake.discarded = [{ reason: 'no_encodable_target_codec', track: { type: 'audio' } }];
    const { mediaAudioEngine } = await engines();
    await mediaAudioEngine.run([song], {}, 'm4a', ctx());
    expect(ffmpegRuns).toEqual(['ffmpeg-audio:song.wav:m4a']);
  });

  it('falls back when Mediabunny fails partway', async () => {
    fake.execute = async () => {
      throw new Error('decoder error');
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { mediaAudioEngine } = await engines();
    await mediaAudioEngine.run([song], {}, 'wav', ctx());
    expect(ffmpegRuns).toEqual(['ffmpeg-audio:song.wav:wav']);
  });

  it('can be told to use ffmpeg.wasm', async () => {
    localStorage.setItem('convertit:media-engine', 'ffmpeg');
    const { mediaAudioEngine } = await engines();
    await mediaAudioEngine.run([song], {}, 'wav', ctx());
    expect(ffmpegRuns).toEqual(['ffmpeg-audio:song.wav:wav']);
  });

  it('reports progress and stops when cancelled', async () => {
    const abort = new AbortController();
    fake.execute = async (conversion) => {
      conversion.onProgress?.(0.5);
      abort.abort();
    };
    const { mediaAudioEngine } = await engines();
    const c = ctx(abort.signal);
    await expect(mediaAudioEngine.run([song], {}, 'wav', c)).rejects.toMatchObject({ code: 'CONVERSION_CANCELLED' });
    expect(c.onProgress).toHaveBeenCalledWith(50);
    expect(fake.cancelled).toBe(true);
    expect(ffmpegRuns).toEqual([]);
  });

  it('says so when a file has no sound', async () => {
    fake.hasAudio = false;
    const { mediaAudioEngine } = await engines();
    await expect(mediaAudioEngine.run([new File(['x'], 'silent.mp4')], {}, 'mp3', ctx())).rejects.toMatchObject({ code: 'CONVERSION_FAILED' });
  });
});

/** The per-track video options the last conversion was set up with, for a track of this size. */
async function videoOptions(width: number, height: number): Promise<unknown> {
  const video = fake.initOptions.video as (track: unknown) => Promise<unknown>;
  return video({ getDisplayWidth: async () => width, getDisplayHeight: async () => height });
}

describe('mediaVideoEngine', () => {
  it('encodes MP4 as H.264 and AAC at the chosen quality', async () => {
    const { mediaVideoEngine } = await engines();
    const [result] = await mediaVideoEngine.run([new File(['x'], 'clip.mov')], { crf: '18' }, 'mp4', ctx());
    expect(result).toMatchObject({ filename: 'clip.mp4', mime: 'video/mp4' });
    expect(await videoOptions(1920, 1080)).toEqual({ codec: 'avc', bitrate: 'very-high', forceTranscode: true });
    expect(fake.initOptions.audio).toMatchObject({ codec: 'aac' });
  });

  it('caps the resolution on the shorter side, and never enlarges', async () => {
    const { mediaVideoEngine } = await engines();
    await mediaVideoEngine.run([new File(['x'], 'clip.mov')], { resolution: '720' }, 'mp4', ctx());
    expect(await videoOptions(1920, 1080)).toMatchObject({ width: 1280, height: 720, fit: 'fill' });
    expect(await videoOptions(1080, 1920)).toMatchObject({ width: 720, height: 1280 });
    expect(await videoOptions(640, 360)).not.toHaveProperty('width');
  });

  it('hands a file with no picture track (MPEG-PS read as MP3) to ffmpeg.wasm', async () => {
    fake.hasVideo = false;
    const { mediaVideoEngine } = await engines();
    await mediaVideoEngine.run([new File(['x'], 'old.mpg')], {}, 'mp4', ctx());
    expect(ffmpegRuns).toEqual(['ffmpeg-video:old.mpg:mp4']);
  });

  it('falls back to ffmpeg.wasm for AVI', async () => {
    fake.canRead = false;
    const { mediaVideoEngine } = await engines();
    await mediaVideoEngine.run([new File(['x'], 'old.avi')], {}, 'webm', ctx());
    expect(ffmpegRuns).toEqual(['ffmpeg-video:old.avi:webm']);
  });
});

describe('GIF helpers', () => {
  it('never enlarges and keeps the height even', () => {
    expect(gifSize(1920, 1080, 480)).toEqual({ width: 480, height: 270 });
    expect(gifSize(320, 181, 480)).toEqual({ width: 320, height: 182 });
  });

  it('spreads frames at the chosen rate', () => {
    expect(frameTimes(0, 1, 4)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(frameTimes(0.5, 0.1, 15)).toHaveLength(1);
  });
});
