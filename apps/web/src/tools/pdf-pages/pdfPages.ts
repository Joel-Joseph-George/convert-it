import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import type * as PdfJs from "pdfjs-dist";
import {
  displayRectToPdf,
  type FractionRect,
} from "@/features/engines/pdfGeometry";
import { addImagePage, type ImageFit } from "@/features/engines/pdfImages";

export type { ImageFit };

/** Shared helpers for the PDF Editor and Sign PDF pages. */

export class PdfPageError extends Error {}

/** A file added to the PDF Editor: a PDF (all its pages) or an image (one page). */
export interface EditorSource {
  id: string;
  file: File;
  kind: "pdf" | "image";
}

/** One page of the output: which source and page, plus extra clockwise rotation. */
export interface EditorPage {
  sourceId: string;
  /** 0-based page index in the source PDF (0 for images). */
  index: number;
  rotation: number;
}

function addRotation(page: PDFPage, extra: number): void {
  page.setRotation(
    degrees((((page.getRotation().angle + extra) % 360) + 360) % 360),
  );
}

/** Load each PDF source used by `pages` once. */
async function loadSources(
  sources: EditorSource[],
  pages: EditorPage[],
): Promise<{ byId: Map<string, EditorSource>; docs: Map<string, PDFDocument> }> {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const docs = new Map<string, PDFDocument>();
  for (const page of pages) {
    const source = byId.get(page.sourceId);
    if (!source) throw new PdfPageError("A page's file was removed.");
    if (source.kind === "pdf" && !docs.has(source.id)) {
      docs.set(source.id, await loadForEditing(await source.file.arrayBuffer()));
    }
  }
  return { byId, docs };
}

/**
 * Build one PDF from `pages`, in order. All pages needed from a source PDF are
 * copied in a single call, so its shared fonts and images are copied only once.
 */
export async function buildPdf(
  sources: EditorSource[],
  pages: EditorPage[],
  imageFit: ImageFit = "a4",
): Promise<Uint8Array> {
  if (pages.length === 0) throw new PdfPageError("Keep at least one page.");
  const { byId, docs } = await loadSources(sources, pages);
  const out = await PDFDocument.create();

  const copied = new Map<string, PDFPage[]>();
  for (const [id, doc] of docs) {
    const indices = pages.filter((p) => p.sourceId === id).map((p) => p.index);
    copied.set(id, await out.copyPages(doc, indices));
  }

  const used = new Map<string, number>();
  for (const edit of pages) {
    const source = byId.get(edit.sourceId) as EditorSource;
    let page: PDFPage;
    if (source.kind === "pdf") {
      const n = used.get(source.id) ?? 0;
      used.set(source.id, n + 1);
      const copy = copied.get(source.id)?.[n];
      if (!copy) throw new PdfPageError("Could not copy a page.");
      page = out.addPage(copy);
    } else {
      page = await addImagePage(out, source.file, imageFit);
    }
    addRotation(page, edit.rotation);
  }
  return out.save();
}

/** One PDF per page, in order. Each source PDF is read once. */
export async function splitPages(
  sources: EditorSource[],
  pages: EditorPage[],
  imageFit: ImageFit = "a4",
): Promise<Uint8Array[]> {
  if (pages.length === 0) throw new PdfPageError("Keep at least one page.");
  const { byId, docs } = await loadSources(sources, pages);
  const out: Uint8Array[] = [];
  for (const edit of pages) {
    const source = byId.get(edit.sourceId) as EditorSource;
    const doc = await PDFDocument.create();
    const src = docs.get(source.id);
    let page: PDFPage;
    if (src) {
      const [copy] = await doc.copyPages(src, [edit.index]);
      page = doc.addPage(copy);
    } else {
      page = await addImagePage(doc, source.file, imageFit);
    }
    addRotation(page, edit.rotation);
    out.push(await doc.save());
  }
  return out;
}

async function loadForEditing(
  bytes: ArrayBuffer | Uint8Array,
): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (err instanceof Error && /encrypted/i.test(err.message)) {
      throw new PdfPageError(
        "This PDF is password protected. Unlock it first with Unlock PDF.",
      );
    }
    throw new PdfPageError("Could not read this PDF.");
  }
}

/** Move one item to another position (used for page reordering). */
export function movePage<T>(items: T[], from: number, to: number): T[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  )
    return items;
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** An image (PNG) placed on a page, positioned as fractions of the displayed page. */
export interface Stamp {
  page: number;
  rect: FractionRect;
  png: Uint8Array;
}

export async function applyStamps(
  bytes: ArrayBuffer | Uint8Array,
  stamps: Stamp[],
): Promise<Uint8Array> {
  const doc = await loadForEditing(bytes);
  const cache = new Map<
    Uint8Array,
    Awaited<ReturnType<PDFDocument["embedPng"]>>
  >();
  for (const stamp of stamps) {
    const page = doc.getPage(stamp.page);
    let image = cache.get(stamp.png);
    if (!image) {
      image = await doc.embedPng(stamp.png);
      cache.set(stamp.png, image);
    }
    const place = displayRectToPdf(
      page.getRotation().angle,
      page.getCropBox(),
      stamp.rect,
    );
    page.drawImage(image, {
      x: place.x,
      y: place.y,
      width: place.width,
      height: place.height,
      rotate: degrees(place.rotate),
    });
  }
  return doc.save();
}

/** Open a PDF for previews with pdf.js (worker served from /vendor). */
export async function openPreview(
  bytes: ArrayBuffer,
): Promise<PdfJs.PDFDocumentLoadingTask> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
  return pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) });
}

/** Render a page (as displayed, with its own rotation) to a canvas `width` CSS px wide. */
export async function renderPreview(
  pdf: PdfJs.PDFDocumentProxy,
  pageNumber: number,
  width: number,
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: (width / base.width) * ratio });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new PdfPageError("Canvas is unavailable in this browser.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return canvas;
}

export function baseName(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name || "document";
}

/** Each selected page followed by a copy of it. `copyKey` gives the copy a key of its own. */
export function duplicatePages<T extends { key: string }>(
  items: T[],
  selected: ReadonlySet<string>,
  copyKey: (item: T) => string,
): T[] {
  return items.flatMap((item) =>
    selected.has(item.key) ? [item, { ...item, key: copyKey(item) }] : [item],
  );
}

/**
 * Reverse the order of the pages. With a selection, only the selected pages
 * swap places among themselves; the others stay where they are.
 */
export function reversePages<T extends { key: string }>(
  items: T[],
  selected: ReadonlySet<string> = new Set(),
): T[] {
  if (selected.size === 0) return items.slice().reverse();
  const picked = items.filter((item) => selected.has(item.key)).reverse();
  let next = 0;
  return items.map((item) => (selected.has(item.key) ? (picked[next++] as T) : item));
}

/** Keep the pages at odd (1st, 3rd…) or even (2nd, 4th…) positions in the current order. */
export function keepParity<T>(items: T[], parity: "odd" | "even"): T[] {
  return items.filter((_, i) => (parity === "odd" ? i % 2 === 0 : i % 2 === 1));
}
