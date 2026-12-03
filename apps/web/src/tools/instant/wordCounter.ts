import type { InstantTool } from './types';

/** Average adult silent-reading and speaking speeds, in words per minute. */
const READING_WPM = 238;
const SPEAKING_WPM = 150;

const graphemes = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;
const wordSegmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'word' })
  : null;

/** Characters as people count them: an emoji or an accented letter is one. */
export function countCharacters(text: string): number {
  if (!graphemes) return Array.from(text).length;
  return Array.from(graphemes.segment(text)).length;
}

/** Words, including languages written without spaces (Chinese, Japanese, Thai). */
export function countWords(text: string): number {
  if (!wordSegmenter) return text.split(/\s+/).filter(Boolean).length;
  let n = 0;
  for (const part of wordSegmenter.segment(text)) if (part.isWordLike) n++;
  return n;
}

export function countSentences(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  // A sentence ends at . ! ? (or their CJK forms) followed by space or the end; a last one may have no stop.
  const parts = trimmed.split(/(?<=[.!?。！？])["')\]]*\s+/).filter((s) => /[\p{L}\p{N}]/u.test(s));
  return parts.length;
}

export function countParagraphs(text: string): number {
  return text.split(/\n\s*\n/).filter((p) => p.trim()).length;
}

/** "45 sec", "3 min", "1 h 5 min". */
export function formatDuration(minutes: number): string {
  if (minutes === 0) return '0 sec';
  const seconds = Math.max(1, Math.round(minutes * 60));
  if (seconds < 60) return `${seconds} sec`;
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${total} min`;
}

const number = new Intl.NumberFormat();

export const wordCounter: InstantTool = {
  run({ text }) {
    const words = countWords(text);
    const lines = text ? text.split(/\r\n|\r|\n/).length : 0;
    return [
      {
        kind: 'stats',
        items: [
          { label: 'Words', value: number.format(words) },
          { label: 'Characters', value: number.format(countCharacters(text)) },
          { label: 'Without spaces', value: number.format(countCharacters(text.replace(/\s/g, ''))) },
          { label: 'Sentences', value: number.format(countSentences(text)) },
          { label: 'Paragraphs', value: number.format(countParagraphs(text)) },
          { label: 'Lines', value: number.format(lines) },
          { label: 'Reading time', value: formatDuration(words / READING_WPM) },
          { label: 'Speaking time', value: formatDuration(words / SPEAKING_WPM) },
        ],
      },
    ];
  },
};
