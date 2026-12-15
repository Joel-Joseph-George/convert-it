import { PDFHexString, PDFString, type PDFDocument, type PDFPage, type PDFRef } from 'pdf-lib';
import { displayPointToPdf, displayRectToBox, displaySize, type Box, type FractionRect } from '../pdfGeometry';
import { loadPdf, parseHexColor } from './common';

/**
 * PDF annotator: highlights, freehand drawings and sticky-note comments saved
 * as real PDF annotations (/Highlight, /Ink, /Text), each with an appearance
 * stream so every reader draws them the same way. Positions come in as
 * fractions of the page as displayed (top-left origin) and are mapped to the
 * page's own coordinates, so rotated pages work too.
 */

export interface Point {
  x: number;
  y: number;
}

interface Common {
  /** 0-based page index. */
  page: number;
  /** Hex colour, e.g. #ffd400. */
  color: string;
  /** Optional comment shown by the reader (the note's text for comments). */
  comment?: string;
}

export interface HighlightAnnotation extends Common {
  kind: 'highlight';
  rect: FractionRect;
}

export interface InkAnnotation extends Common {
  kind: 'ink';
  /** Strokes of points, as fractions of the displayed page. */
  strokes: Point[][];
  /** Line width in points. */
  width: number;
}

export interface NoteAnnotation extends Common {
  kind: 'note';
  /** Top-left corner of the note icon. */
  at: Point;
}

export type Annotation = HighlightAnnotation | InkAnnotation | NoteAnnotation;

/** Longest comment kept; a reader's pop-up isn't meant for essays. */
export const MAX_COMMENT_LENGTH = 5000;
/** Most points in one stroke (a long scribble is thinned to this). */
export const MAX_STROKE_POINTS = 4000;
/** Size of a note icon, in points. */
export const NOTE_SIZE = 20;

/** Comment text safe to store: no control characters except line breaks and tabs, trimmed, capped. */
export function cleanComment(text: string | undefined): string {
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  return (text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_COMMENT_LENGTH);
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** Keep every point within the page and at most `max` points, evenly picked. */
export function thinStroke(points: Point[], max = MAX_STROKE_POINTS): Point[] {
  const clean = points.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }));
  if (clean.length <= max) return clean;
  const out: Point[] = [];
  const step = (clean.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(clean[Math.round(i * step)] as Point);
  return out;
}

const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();

function pdfDate(date: Date): string {
  const p = (v: number) => String(v).padStart(2, '0');
  return `D:${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`;
}

function colorOf(hex: string): [number, number, number] {
  const c = parseHexColor(hex, parseHexColor('#ffd400'));
  return [c.red, c.green, c.blue];
}

function rectArray(box: Box): number[] {
  return [box.x, box.y, box.x + box.width, box.y + box.height];
}

/** What pdf-lib's context.obj() accepts: plain objects, arrays, numbers and names. */
type Literal = Parameters<PDFDocument['context']['stream']>[1];

interface Built {
  subtype: 'Highlight' | 'Ink' | 'Text';
  rect: Box;
  appearance: string;
  extra: NonNullable<Literal>;
  resources?: NonNullable<Literal>;
}

function buildHighlight(page: PDFPage, a: HighlightAnnotation): Built {
  const rect = displayRectToBox(page.getRotation().angle, page.getCropBox(), {
    x: clamp01(a.rect.x),
    y: clamp01(a.rect.y),
    w: Math.min(clamp01(a.rect.w), 1 - clamp01(a.rect.x)),
    h: Math.min(clamp01(a.rect.h), 1 - clamp01(a.rect.y)),
  });
  const { x, y, width, height } = rect;
  const [r, g, b] = colorOf(a.color);
  return {
    subtype: 'Highlight',
    rect,
    // Multiply, like a highlighter pen: the text underneath stays readable.
    appearance: `/GS0 gs ${n(r)} ${n(g)} ${n(b)} rg ${n(x)} ${n(y)} ${n(width)} ${n(height)} re f`,
    resources: { ExtGState: { GS0: { Type: 'ExtGState', BM: 'Multiply' } } },
    extra: { QuadPoints: [x, y + height, x + width, y + height, x, y, x + width, y] },
  };
}

function buildInk(page: PDFPage, a: InkAnnotation): Built | null {
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const width = Math.min(Math.max(Number.isFinite(a.width) ? a.width : 2, 0.5), 40);
  const strokes = a.strokes
    .filter((s) => s.length > 0)
    .map((s) => thinStroke(s).map((p) => displayPointToPdf(rotation, box, p.x, p.y)));
  if (strokes.length === 0) return null;
  const all = strokes.flat();
  const minX = Math.min(...all.map((p) => p.x)) - width;
  const minY = Math.min(...all.map((p) => p.y)) - width;
  const maxX = Math.max(...all.map((p) => p.x)) + width;
  const maxY = Math.max(...all.map((p) => p.y)) + width;
  const [r, g, b] = colorOf(a.color);
  const paths = strokes
    .map((s) => {
      const [head, ...rest] = s.length === 1 ? [s[0], s[0]] : s;
      if (!head) return '';
      return `${n(head.x)} ${n(head.y)} m ${rest.map((p) => (p ? `${n(p.x)} ${n(p.y)} l` : '')).join(' ')} S`;
    })
    .join('\n');
  return {
    subtype: 'Ink',
    rect: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    appearance: `${n(width)} w 1 J 1 j ${n(r)} ${n(g)} ${n(b)} RG\n${paths}`,
    extra: {
      InkList: strokes.map((s) => s.flatMap((p) => [p.x, p.y])),
      BS: { Type: 'Border', W: width, S: 'S' },
    },
  };
}

function buildNote(page: PDFPage, a: NoteAnnotation): Built {
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const { width: dw, height: dh } = displaySize(rotation, box);
  const w = Math.min(NOTE_SIZE / dw, 1);
  const h = Math.min(NOTE_SIZE / dh, 1);
  const rect = displayRectToBox(rotation, box, {
    x: Math.min(clamp01(a.at.x), 1 - w),
    y: Math.min(clamp01(a.at.y), 1 - h),
    w,
    h,
  });
  const { x, y, width, height } = rect;
  const [r, g, b] = colorOf(a.color);
  // A small note: a filled square with a dark edge and three lines of "text".
  const lines = [0.68, 0.5, 0.32]
    .map((f) => `${n(x + width * 0.22)} ${n(y + height * f)} m ${n(x + width * 0.78)} ${n(y + height * f)} l`)
    .join(' ');
  return {
    subtype: 'Text',
    rect,
    appearance: `${n(r)} ${n(g)} ${n(b)} rg 0.25 0.25 0.25 RG 1 w ${n(x + 0.5)} ${n(y + 0.5)} ${n(width - 1)} ${n(height - 1)} re B 1 w ${lines} S`,
    extra: { Name: 'Comment', Open: false },
  };
}

function addOne(doc: PDFDocument, page: PDFPage, a: Annotation, id: string, now: Date): PDFRef | null {
  const built = a.kind === 'highlight' ? buildHighlight(page, a) : a.kind === 'ink' ? buildInk(page, a) : buildNote(page, a);
  if (!built || built.rect.width <= 0 || built.rect.height <= 0) return null;
  const { context } = doc;
  const appearance = context.register(
    context.stream(built.appearance, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: rectArray(built.rect),
      ...(built.resources ? { Resources: built.resources } : {}),
    }),
  );
  const comment = cleanComment(a.comment);
  const annotation = context.obj({
    Type: 'Annot',
    Subtype: built.subtype,
    Rect: rectArray(built.rect),
    C: colorOf(a.color),
    // Print; notes also keep their size and stay upright when zooming or turning the page.
    F: built.subtype === 'Text' ? 28 : 4,
    P: page.ref,
    AP: { N: appearance },
    ...built.extra,
  });
  annotation.set(context.obj('NM'), PDFString.of(id));
  annotation.set(context.obj('M'), PDFString.of(pdfDate(now)));
  if (comment) annotation.set(context.obj('Contents'), PDFHexString.fromText(comment));
  return context.register(annotation);
}

/** Add the annotations to the PDF and return the new file. Existing annotations are kept. */
export async function addAnnotations(
  bytes: ArrayBuffer | Uint8Array,
  annotations: Annotation[],
  name = 'This PDF',
  now = new Date(),
): Promise<Uint8Array> {
  const doc = await loadPdf(bytes, name);
  const pages = doc.getPages();
  let count = 0;
  for (const a of annotations) {
    const page = pages[a.page];
    if (!page) continue;
    const ref = addOne(doc, page, a, `convertit-${now.getTime().toString(36)}-${count + 1}`, now);
    if (!ref) continue;
    page.node.addAnnot(ref);
    count++;
  }
  return doc.save();
}
