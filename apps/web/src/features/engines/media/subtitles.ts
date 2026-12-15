/**
 * SRT and WebVTT subtitles: read either, write either, shift the timing.
 * Used by the SRT ⇄ VTT converter and by Add Subtitles, which always hands
 * ffmpeg a clean SRT it wrote itself (never the user's file as it is).
 */

export interface Cue {
  /** Milliseconds from the start. */
  start: number;
  end: number;
  /** Plain lines of text (SRT/VTT inline tags such as <i> are kept). */
  text: string;
}

/** More cues than this is not a subtitle file (a 3-hour film has about 2,000). */
export const MAX_CUES = 50_000;

const TIME = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
const TIMING = new RegExp(`^\\s*${TIME.source}\\s*-->\\s*${TIME.source}`);

function ms(h: string | undefined, m: string, s: string, frac: string): number {
  return ((Number(h ?? 0) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(frac.padEnd(3, '0'));
}

/** Read SRT or WebVTT text. Cue numbers, VTT headers, NOTE/STYLE/REGION blocks and cue settings are dropped. */
export function parseSubtitles(text: string): Cue[] {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: Cue[] = [];
  let i = 0;
  while (i < lines.length) {
    const match = TIMING.exec(lines[i] ?? '');
    if (!match) {
      i++;
      continue;
    }
    const [, h1, m1 = '0', s1 = '0', f1 = '0', h2, m2 = '0', s2 = '0', f2 = '0'] = match;
    const body: string[] = [];
    i++;
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !TIMING.test(lines[i] ?? '')) {
      body.push((lines[i] ?? '').trimEnd());
      i++;
    }
    // A cue number right before the next timing line belongs to that cue, not this one.
    if (i < lines.length && TIMING.test(lines[i] ?? '') && /^\d+$/.test(body[body.length - 1] ?? '')) body.pop();
    const start = ms(h1, m1, s1, f1);
    const end = ms(h2, m2, s2, f2);
    if (body.length && end > start) cues.push({ start, end, text: body.join('\n') });
    if (cues.length > MAX_CUES) throw new Error(`More than ${MAX_CUES.toLocaleString()} subtitles: this doesn't look like a subtitle file.`);
  }
  return cues;
}

function stamp(total: number, sep: ',' | '.'): string {
  const t = Math.max(0, Math.round(total));
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor((t % 3_600_000) / 60_000);
  const s = Math.floor((t % 60_000) / 1000);
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(t % 1000, 3)}`;
}

/** A blank line inside a cue would end it early; "-->" would start a new one. */
const cleanText = (text: string): string =>
  text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => l.replace(/-->/g, '->'))
    .join('\n');

/** SRT players show only <i>, <b>, <u> and <font>; WebVTT voice, class, language and timestamp tags would show as text. */
const srtText = (text: string): string => text.replace(/<\/?(?:v|c|lang|ruby|rt)(?:[.\s][^>]*)?>|<\d[\d:.]*>/g, '');

export function toSrt(cues: readonly Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${cleanText(srtText(c.text))}\n`).join('\n');
}

export function toVtt(cues: readonly Cue[]): string {
  return `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${cleanText(c.text)}\n`).join('\n')}`;
}

/** Move every cue by `offset` ms (negative is earlier). Cues pushed wholly before 0 are dropped. */
export function shiftCues(cues: readonly Cue[], offset: number): Cue[] {
  return cues
    .map((c) => ({ ...c, start: Math.max(0, c.start + offset), end: c.end + offset }))
    .filter((c) => c.end > c.start);
}

/** "en" / "eng" / "English" style input → a 3-letter ISO 639-2 code ffmpeg accepts, or "und". */
const LANGUAGES: Record<string, string> = {
  en: 'eng', es: 'spa', fr: 'fra', de: 'deu', it: 'ita', pt: 'por', nl: 'nld', ru: 'rus', ar: 'ara', hi: 'hin',
  ml: 'mal', ta: 'tam', te: 'tel', bn: 'ben', ja: 'jpn', zh: 'zho', ko: 'kor', tr: 'tur', pl: 'pol', sv: 'swe',
};
export function languageCode(value: string): string {
  const v = value.trim().toLowerCase();
  if (/^[a-z]{3}$/.test(v)) return v;
  return LANGUAGES[v] ?? 'und';
}
