/** Helpers for the Voice Recorder page. */

export type VoiceFormat = 'mp3' | 'm4a' | 'wav' | 'ogg';

/** What MediaRecorder can write, best first: Opus in WebM or Ogg, then AAC in MP4 (Safari). */
const CANDIDATES: { mime: string; ext: string }[] = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/webm', ext: 'webm' },
];

export function pickAudioMime(isTypeSupported: (type: string) => boolean): { mime: string; ext: string } | null {
  return CANDIDATES.find((c) => isTypeSupported(c.mime)) ?? null;
}

export function voiceName(date: Date, ext: string): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `voice-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.${ext}`;
}

/** A plain message for a microphone that could not start. */
export function micErrorMessage(err: unknown): string {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was blocked. Allow it in the address bar (or your phone settings) and try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'The microphone is in use by another app. Close it and try again.';
  return `Recording could not start: ${(err as Error)?.message ?? String(err)}`;
}
