import type { ConvertContext, ConvertResult } from '@/features/engines/types';
import { EngineError } from '@/features/engines/types';

/**
 * Screen Recorder helpers: which MediaRecorder format to ask for, capturing
 * the screen with optional microphone and system sound, and saving a
 * (trimmed) recording as WebM or MP4.
 */

export type RecordingFormat = 'webm' | 'mp4';

const CANDIDATES: Record<RecordingFormat, string[]> = {
  mp4: ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'],
  webm: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
};

/**
 * The MIME type to record with: the wanted format if this browser can
 * record it directly, else the other one (the save step converts it).
 */
export function pickRecorderMime(
  wanted: RecordingFormat,
  isTypeSupported: (type: string) => boolean,
): { mime: string; container: RecordingFormat } | null {
  const order: RecordingFormat[] = wanted === 'mp4' ? ['mp4', 'webm'] : ['webm', 'mp4'];
  for (const container of order) {
    const mime = CANDIDATES[container].find((t) => isTypeSupported(t));
    if (mime) return { mime, container };
  }
  return null;
}

/** "screen-recording-2026-12-14-153012.webm" */
export function recordingName(date: Date, ext: string): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `screen-recording-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.${ext}`;
}

export interface Capture {
  stream: MediaStream;
  /** Stops every source track and the audio mixer. */
  stop: () => void;
  /** True when system or tab audio was actually shared. */
  hasSystemAudio: boolean;
  hasMic: boolean;
}

/**
 * Ask for the screen (and optionally the microphone). When both system sound
 * and the microphone are on, they are mixed into one track with Web Audio.
 */
export async function startCapture(opts: { systemAudio: boolean; mic: boolean }): Promise<Capture> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new EngineError(
      'UNSUPPORTED',
      'This browser cannot record the screen. Try a desktop version of Chrome, Edge or Firefox.',
    );
  }
  const display = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 30 } },
    audio: opts.systemAudio,
  });
  let mic: MediaStream | null = null;
  if (opts.mic) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      display.getTracks().forEach((t) => t.stop());
      throw new EngineError(
        'PERMISSION_DENIED',
        `The microphone could not be used (${(err as Error).message}). Turn it off or allow it and try again.`,
      );
    }
  }
  const systemTracks = display.getAudioTracks();
  const micTracks = mic?.getAudioTracks() ?? [];
  const tracks: MediaStreamTrack[] = [...display.getVideoTracks()];
  let mixer: AudioContext | null = null;
  if (systemTracks.length && micTracks.length) {
    mixer = new AudioContext();
    const dest = mixer.createMediaStreamDestination();
    mixer.createMediaStreamSource(new MediaStream(systemTracks)).connect(dest);
    mixer.createMediaStreamSource(new MediaStream(micTracks)).connect(dest);
    tracks.push(...dest.stream.getAudioTracks());
  } else {
    tracks.push(...systemTracks, ...micTracks);
  }
  return {
    stream: new MediaStream(tracks),
    hasSystemAudio: systemTracks.length > 0,
    hasMic: micTracks.length > 0,
    stop: () => {
      display.getTracks().forEach((t) => t.stop());
      mic?.getTracks().forEach((t) => t.stop());
      void mixer?.close();
    },
  };
}

/** A friendlier message for getDisplayMedia/getUserMedia failures. */
export function captureErrorMessage(err: unknown): string | null {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') return null; // The user cancelled the picker.
  if (err instanceof EngineError) return err.message;
  if (name === 'NotFoundError') return 'No screen or microphone was found to record.';
  if (name === 'NotReadableError') return 'The screen could not be captured. Close other recording apps and try again.';
  return `Recording could not start: ${(err as Error)?.message ?? String(err)}`;
}

/**
 * Save a recording, trimmed to [start, end], as WebM or MP4. Same format and
 * no trim returns the file untouched; a trim in the same format copies the
 * packets; a change of format re-encodes.
 */
export async function saveRecording(
  file: File,
  opts: { start: number; end: number; duration: number; format: RecordingFormat },
  ctx: ConvertContext,
): Promise<ConvertResult> {
  const { baseName, extensionOf } = await import('@/features/engines/media/mediaMath');
  const sameFormat = extensionOf(file.name) === opts.format;
  const trimmed = opts.start > 0.05 || opts.end < opts.duration - 0.05;
  if (sameFormat && !trimmed) {
    ctx.onProgress(100);
    return { filename: file.name, blob: file, mime: file.type || `video/${opts.format}`, sizeBytes: file.size };
  }
  if (sameFormat) {
    const { trimVideo } = await import('@/features/engines/media/trim');
    return trimVideo(file, { start: opts.start, end: opts.end, exact: false }, ctx);
  }
  // Change of container: re-encode with the target's usual codecs.
  const { loadMediabunny, ensureEncoder } = await import('@/features/engines/mediaEngine');
  const { openInput, runConversion, toResult, withFallback, ffmpeg, ffTime } =
    await import('@/features/engines/media/common');
  const name = `${baseName(file.name)}.${opts.format}`;
  const mime = `video/${opts.format}`;
  return withFallback(
    ctx,
    async () => {
      const mb = await loadMediabunny();
      const input = openInput(mb, file);
      try {
        if (!(await input.canRead())) return null;
        const format =
          opts.format === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
        const output = new mb.Output({ format, target: new mb.BufferTarget() });
        const audioCodec = opts.format === 'mp4' ? 'aac' : 'opus';
        await ensureEncoder(mb, audioCodec);
        const buffer = await runConversion(
          mb,
          {
            input,
            output,
            tracks: 'primary',
            ...(trimmed ? { trim: { start: opts.start, end: opts.end } } : {}),
            video: { codec: opts.format === 'mp4' ? 'avc' : 'vp9', forceTranscode: true, bitrate: mb.QUALITY_HIGH },
            audio: { codec: audioCodec, forceTranscode: true, ...(audioCodec === 'opus' ? { sampleRate: 48000 } : {}) },
          },
          output,
          ['video'],
          ctx,
        );
        return buffer ? toResult(buffer, name, mime) : null;
      } finally {
        input.dispose();
      }
    },
    async () =>
      toResult(
        await ffmpeg(
          file,
          opts.format,
          (inp, out) => [
            ...(trimmed ? ['-ss', ffTime(opts.start)] : []),
            '-i',
            inp,
            ...(trimmed ? ['-t', ffTime(opts.end - opts.start)] : []),
            ...(opts.format === 'mp4'
              ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-c:a', 'aac']
              : ['-c:v', 'libvpx', '-crf', '12', '-b:v', '2M', '-c:a', 'libvorbis']),
            out,
          ],
          ctx,
        ),
        name,
        mime,
      ),
  );
}
