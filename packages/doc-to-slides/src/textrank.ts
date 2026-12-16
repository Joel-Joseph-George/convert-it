/**
 * Extractive summarizing with TextRank: sentences are nodes, weighted by how
 * many important words they share (TF-IDF cosine similarity), and PageRank
 * finds the most "central" ones. No model, no network: plain arithmetic.
 */

const STOPWORDS = new Set(
  (
    'a about above after again against all also am an and any are as at be because been before being below ' +
    'between both but by can could did do does doing down during each either else etc even ever every few for ' +
    'from further had has have having he her here hers herself him himself his how however i if in into is it ' +
    'its itself just let like may me might more most must my myself no nor not now of off on once one only or ' +
    'other our ours ourselves out over own per same shall she should so some such than that the their theirs ' +
    'them themselves then there these they this those through thus to too under until up upon us very via was ' +
    'we were what when where whether which while who whom whose why will with within without would yet you ' +
    'your yours yourself yourselves'
  ).split(' '),
);

/** Lower-cased content words of a sentence, lightly stemmed so "plans" and "planning" match. */
export function contentWords(sentence: string): string[] {
  // Numbers count as words: "10:00" and "300 euros" are often what two sentences share.
  const words = sentence.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
  const out: string[] = [];
  for (const raw of words) {
    const w = raw.replace(/['’]s$/, '');
    if (w.length < 2 || STOPWORDS.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('ly')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Splits text into sentences, using the browser's sentence segmenter when there is one. */
export function splitSentences(text: string, locale = 'en'): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  let parts: string[];
  if (Seg) {
    parts = Array.from(new Seg(locale, { granularity: 'sentence' }).segment(clean), (s) => s.segment);
  } else {
    parts = clean.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/);
  }
  // The segmenter splits after abbreviations like "e.g." and "Dr."; glue those back.
  const merged: string[] = [];
  for (const p of parts.map((s) => s.trim()).filter(Boolean)) {
    const prev = merged[merged.length - 1];
    if (prev && (/\b(e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|Prof|St|No|Fig)\.$/i.test(prev) || p.length < 3)) {
      merged[merged.length - 1] = `${prev} ${p}`;
    } else {
      merged.push(p);
    }
  }
  return merged;
}

/** Inverse document frequency of each word, across every sentence of the document. */
export function buildIdf(sentenceWords: string[][]): Map<string, number> {
  const df = new Map<string, number>();
  for (const words of sentenceWords) {
    for (const w of new Set(words)) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const n = sentenceWords.length;
  const idf = new Map<string, number>();
  for (const [w, count] of df) idf.set(w, Math.log(1 + n / count));
  return idf;
}

function vector(words: string[], idf: Map<string, number>): Map<string, number> {
  const v = new Map<string, number>();
  for (const w of words) v.set(w, (v.get(w) ?? 0) + (idf.get(w) ?? 1));
  return v;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [w, x] of a) {
    na += x * x;
    const y = b.get(w);
    if (y) dot += x * y;
  }
  for (const y of b.values()) nb += y * y;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** How much two sentences say the same thing, from 0 (nothing shared) to 1. */
export function similarity(a: string, b: string, idf: Map<string, number>): number {
  return cosine(vector(contentWords(a), idf), vector(contentWords(b), idf));
}

export interface RankInput {
  text: string;
  /** Extra weight, e.g. for list items or a section's opening sentence. */
  boost?: number;
}

/**
 * Scores sentences with TextRank. Returns one score per input, in input order;
 * higher is more important. `idf` should come from the whole document, so a
 * word common everywhere (the company name, say) counts for less.
 */
export function rankSentences(items: RankInput[], idf: Map<string, number>, iterations = 40, damping = 0.85): number[] {
  const n = items.length;
  if (n === 0) return [];
  const vecs = items.map((it) => vector(contentWords(it.text), idf));
  const sim: number[][] = vecs.map((a, i) => vecs.map((b, j) => (i === j ? 0 : cosine(a, b))));
  const outSum = sim.map((row) => row.reduce((s, x) => s + x, 0));
  let score = new Array<number>(n).fill(1 / n);
  for (let iter = 0; iter < iterations; iter++) {
    const next = new Array<number>(n).fill((1 - damping) / n);
    for (let j = 0; j < n; j++) {
      const total = outSum[j]!;
      if (!total) continue;
      for (let i = 0; i < n; i++) {
        const w = sim[j]![i]!;
        if (w) next[i]! += (damping * score[j]! * w) / total;
      }
    }
    score = next;
  }
  // A sentence with no shared words gets only the base score; nudge by how many
  // content words it carries so it isn't ranked below empty filler.
  return items.map((it, i) => {
    const words = contentWords(it.text).length;
    const lengthFit = words < 4 ? 0.6 : words > 45 ? 0.75 : 1;
    return (score[i]! + 0.002 * Math.min(words, 20)) * lengthFit * (1 + (it.boost ?? 0));
  });
}
