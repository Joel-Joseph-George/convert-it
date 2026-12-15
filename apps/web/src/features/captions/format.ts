/**
 * Timed text (transcripts, YouTube captions, chapters) as SRT, WebVTT or
 * plain text. Shared by Transcribe and the YouTube subtitles panel.
 */

export interface Cue {
  /** Seconds. */
  start: number;
  end: number;
  text: string;
}

export type CaptionFormat = 'srt' | 'vtt' | 'txt';

export const CAPTION_MIME: Record<CaptionFormat, string> = {
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  txt: 'text/plain',
};

/** "01:02:03,456" (SRT) or "01:02:03.456" (VTT). */
export function timestamp(seconds: number, separator: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rest = ms % 1000;
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(rest, 3)}`;
}

/** "1:02:03" or "2:03" for chapter lists (the format YouTube descriptions use). */
export function clockTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

/** Drop empty cues, collapse whitespace, sort, and give every cue a positive length. */
export function cleanCues(cues: readonly Cue[]): Cue[] {
  return cues
    .map((c) => ({ start: Math.max(0, c.start), end: Math.max(0, c.end), text: c.text.replace(/\s+/g, ' ').trim() }))
    .filter((c) => c.text && Number.isFinite(c.start) && Number.isFinite(c.end))
    .sort((a, b) => a.start - b.start)
    .map((c) => (c.end > c.start ? c : { ...c, end: c.start + 1 }));
}

/** A cue's text must not end the block early: SRT/VTT end a cue at a blank line, VTT also forbids "-->". */
function safeText(text: string): string {
  return text.replace(/\r?\n\s*\r?\n/g, '\n').replace(/-->/g, '→');
}

export function toSrt(cues: readonly Cue[]): string {
  return cleanCues(cues)
    .map((c, i) => `${i + 1}\n${timestamp(c.start, ',')} --> ${timestamp(c.end, ',')}\n${safeText(c.text)}\n`)
    .join('\n');
}

export function toVtt(cues: readonly Cue[]): string {
  const body = cleanCues(cues)
    .map((c) => `${timestamp(c.start, '.')} --> ${timestamp(c.end, '.')}\n${safeText(c.text)}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

/** Plain text: the words as paragraphs, a new paragraph after a pause of `gap` seconds or more. */
export function toText(cues: readonly Cue[], gap = 2): string {
  const paragraphs: string[][] = [];
  let lastEnd = -Infinity;
  for (const c of cleanCues(cues)) {
    if (!paragraphs.length || c.start - lastEnd >= gap) paragraphs.push([]);
    paragraphs[paragraphs.length - 1]?.push(c.text);
    lastEnd = c.end;
  }
  return paragraphs.map((p) => p.join(' ')).join('\n\n') + (paragraphs.length ? '\n' : '');
}

export function formatCues(cues: readonly Cue[], format: CaptionFormat): string {
  return format === 'srt' ? toSrt(cues) : format === 'vtt' ? toVtt(cues) : toText(cues);
}

export interface Chapter {
  start: number;
  end: number;
  title: string;
}

/** Chapters as "0:00 Intro" lines (TXT) or as SRT cues spanning each chapter. */
export function formatChapters(chapters: readonly Chapter[], format: 'txt' | 'srt'): string {
  if (format === 'srt') return toSrt(chapters.map((c) => ({ start: c.start, end: c.end, text: c.title || 'Chapter' })));
  return chapters.map((c) => `${clockTime(c.start)} ${c.title}`.trimEnd()).join('\n') + (chapters.length ? '\n' : '');
}

/** File name for a download: the title made safe, plus an optional suffix and the extension. */
export function captionFilename(title: string, suffix: string, ext: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${safe || 'captions'}${suffix ? `.${suffix}` : ''}.${ext}`;
}
