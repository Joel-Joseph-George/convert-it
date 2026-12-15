import * as React from 'react';
import { Download, FilePlus2, Highlighter, Loader2, MessageSquarePlus, PenLine, Trash2, Undo2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { EngineError } from '@/features/engines/types';
import {
  addAnnotations,
  MAX_COMMENT_LENGTH,
  NOTE_SIZE,
  thinStroke,
  type Annotation,
  type Point,
} from '@/features/engines/pdf/annotate';
import { downloadBlob } from '@/tools/image-editor/render';
import { ContinueWith } from '@/tools/pdf-pages/ContinueWith';
import { pdfFile } from '@/tools/pdf-pages/openPdfIn';
import { baseName } from '@/tools/pdf-pages/pdfPages';
import { takePdfToolHandoff } from '@/tools/pdf-pages/handoff';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { useFinePointer } from '@/lib/device';
import { cn } from '@/lib/utils';
import { MAX_PDF_MB, pdfBlob, renderAtWidth, stagePixels, useOpenedPdf } from './pdfDoc';
import { PageNav } from './PageNav';

const STAGE_WIDTH = 900;
type Tool = 'highlight' | 'draw' | 'note';
type Item = Annotation & { id: number };
/** The page as shown: its picture, and its size in points (for note icons and pen widths). */
interface PageShape {
  url: string;
  width: number;
  height: number;
  ptWidth: number;
  ptHeight: number;
}

const TOOLS: { id: Tool; label: string; icon: typeof Highlighter }[] = [
  { id: 'highlight', label: 'Highlight', icon: Highlighter },
  { id: 'draw', label: 'Draw', icon: PenLine },
  { id: 'note', label: 'Comment', icon: MessageSquarePlus },
];

const COLORS: Record<Tool, { value: string; label: string }[]> = {
  highlight: [
    { value: '#ffd400', label: 'Yellow' },
    { value: '#7cf07c', label: 'Green' },
    { value: '#7cc8ff', label: 'Blue' },
    { value: '#ff9ecf', label: 'Pink' },
  ],
  draw: [
    { value: '#e11d48', label: 'Red' },
    { value: '#1d4ed8', label: 'Blue' },
    { value: '#111827', label: 'Black' },
    { value: '#16a34a', label: 'Green' },
  ],
  note: [
    { value: '#ffd400', label: 'Yellow' },
    { value: '#7cc8ff', label: 'Blue' },
    { value: '#ff9ecf', label: 'Pink' },
    { value: '#7cf07c', label: 'Green' },
  ],
};

const WIDTHS = [
  { value: 1.5, label: 'Thin' },
  { value: 3, label: 'Medium' },
  { value: 6, label: 'Thick' },
];

const STEP = 0.01;
const BIG_STEP = 0.05;

const KIND_LABEL: Record<Annotation['kind'], string> = { highlight: 'Highlight', ink: 'Drawing', note: 'Comment' };

function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}

/** The box an annotation covers on the page, as fractions. */
function boundsOf(a: Annotation, page: PageShape): { x: number; y: number; w: number; h: number } {
  if (a.kind === 'highlight') return a.rect;
  if (a.kind === 'note') return { x: a.at.x, y: a.at.y, w: NOTE_SIZE / page.ptWidth, h: NOTE_SIZE / page.ptHeight };
  const all = a.strokes.flat();
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(Math.max(...xs) - x, 0.01), h: Math.max(Math.max(...ys) - y, 0.01) };
}

/** Move an annotation by (dx, dy), keeping it on the page. */
function moved(a: Item, dx: number, dy: number, page: PageShape): Item {
  const b = boundsOf(a, page);
  const mx = clamp(dx, -b.x, 1 - b.x - b.w);
  const my = clamp(dy, -b.y, 1 - b.y - b.h);
  if (a.kind === 'highlight') return { ...a, rect: { ...a.rect, x: a.rect.x + mx, y: a.rect.y + my } };
  if (a.kind === 'note') return { ...a, at: { x: a.at.x + mx, y: a.at.y + my } };
  return { ...a, strokes: a.strokes.map((s) => s.map((p) => ({ x: p.x + mx, y: p.y + my }))) };
}

/** Annotate PDF: highlight, draw and comment on pages; saved as real PDF annotations. */
export default function AnnotatePdfPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const { doc, loading, error, setError, open, close } = useOpenedPdf();
  const finePointer = useFinePointer();
  const [page, setPage] = React.useState(1);
  const [source, setSource] = React.useState<PageShape | null>(null);
  const [items, setItems] = React.useState<Item[]>([]);
  const [mode, setMode] = React.useState<Tool>('highlight');
  const [colors, setColors] = React.useState<Record<Tool, string>>({ highlight: '#ffd400', draw: '#e11d48', note: '#ffd400' });
  const [penWidth, setPenWidth] = React.useState(3);
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [draft, setDraft] = React.useState<Item | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [output, setOutput] = React.useState<File | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const stage = React.useRef<HTMLDivElement | null>(null);
  const drag = React.useRef<{ pointerId: number; start: Point } | null>(null);
  const nextId = React.useRef(1);
  const elements = React.useRef(new Map<number, HTMLElement>());
  const commentBoxes = React.useRef(new Map<number, HTMLTextAreaElement>());
  const focusComment = React.useRef<number | null>(null);

  // A PDF passed on from the PDF Viewer.
  React.useEffect(() => {
    const handed = takePdfToolHandoff(tool.id);
    if (handed) void load(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  React.useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    setSource(null);
    void (async () => {
      const base = (await doc.pdf.getPage(page)).getViewport({ scale: 1 });
      return { canvas: await renderAtWidth(doc.pdf, page, stagePixels(STAGE_WIDTH)), base };
    })().then(
      ({ canvas, base }) => {
        if (cancelled) return;
        setSource({
          url: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
          ptWidth: base.width,
          ptHeight: base.height,
        });
        canvas.width = 0;
        canvas.height = 0;
      },
      () => !cancelled && setError('Could not draw this page.'),
    );
    return () => {
      cancelled = true;
    };
  }, [doc, page, setError]);

  React.useEffect(() => {
    const id = focusComment.current;
    if (id === null) return;
    focusComment.current = null;
    // After the click that added the note has finished.
    const frame = requestAnimationFrame(() => commentBoxes.current.get(id)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [items]);

  const load = async (file: File): Promise<void> => {
    setSaved(null);
    const opened = await open(file);
    if (!opened) return;
    setPage(1);
    setItems([]);
    setSelectedId(null);
  };

  const shape: PageShape = source ?? { url: '', width: 1, height: 1, ptWidth: 612, ptHeight: 792 };
  const pageItems = items.filter((a) => a.page === page - 1);
  const color = colors[mode];

  const add = (a: Annotation): void => {
    const id = nextId.current++;
    setItems((prev) => [...prev, { ...a, id }]);
    setSelectedId(id);
    setSaved(null);
    if (a.kind === 'note') focusComment.current = id;
    const n = pageItems.filter((x) => x.kind === a.kind).length + 1;
    setAnnouncement(`${KIND_LABEL[a.kind]} ${n} added on page ${page}.`);
  };

  const update = (id: number, fn: (a: Item) => Item): void => {
    setItems((prev) => prev.map((a) => (a.id === id ? fn(a) : a)));
    setSaved(null);
  };

  const remove = (id: number): void => {
    setItems((prev) => prev.filter((a) => a.id !== id));
    setSelectedId(null);
    setSaved(null);
    setAnnouncement('Annotation removed.');
  };

  const undo = (): void => {
    const last = items[items.length - 1];
    if (!last) return;
    remove(last.id);
    if (last.page !== page - 1) setPage(last.page + 1);
  };

  const pointAt = (e: React.PointerEvent): Point => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget && !(e.target instanceof HTMLImageElement) && !(e.target instanceof SVGElement)) return;
    if (e.button !== 0) return;
    const p = pointAt(e);
    if (mode === 'note') {
      // Keep the click from taking focus away from the comment box it opens.
      e.preventDefault();
      const at = { x: clamp(p.x, 0, 1 - NOTE_SIZE / shape.ptWidth), y: clamp(p.y, 0, 1 - NOTE_SIZE / shape.ptHeight) };
      add({ kind: 'note', page: page - 1, at, color, comment: '' });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, start: p };
    setSelectedId(null);
    setDraft(
      mode === 'draw'
        ? { id: 0, kind: 'ink', page: page - 1, strokes: [[p]], color, width: penWidth }
        : { id: 0, kind: 'highlight', page: page - 1, rect: { x: p.x, y: p.y, w: 0, h: 0 }, color },
    );
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const p = pointAt(e);
    setDraft((prev) => {
      if (!prev) return prev;
      if (prev.kind === 'ink') {
        const stroke = prev.strokes[0] ?? [];
        const last = stroke[stroke.length - 1];
        if (last && Math.hypot(last.x - p.x, last.y - p.y) < 0.002) return prev;
        return { ...prev, strokes: [[...stroke, p]] };
      }
      if (prev.kind === 'highlight') {
        const x = Math.min(d.start.x, p.x);
        const y = Math.min(d.start.y, p.y);
        return { ...prev, rect: { x, y, w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) } };
      }
      return prev;
    });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    const done = draft;
    setDraft(null);
    if (!done) return;
    if (done.kind === 'highlight') {
      if (done.rect.w < 0.005 || done.rect.h < 0.003) return;
      add({ kind: 'highlight', page: done.page, rect: done.rect, color: done.color });
    } else if (done.kind === 'ink') {
      add({ kind: 'ink', page: done.page, strokes: done.strokes.map((s) => thinStroke(s)), color: done.color, width: done.width });
    }
  };

  /** Keyboard: add an annotation without a pointer, in the middle of the page. */
  const addWithKeyboard = (): void => {
    const offset = (pageItems.length % 8) * 0.03;
    if (mode === 'note') {
      add({ kind: 'note', page: page - 1, at: { x: 0.1 + offset, y: 0.1 + offset }, color, comment: '' });
    } else if (mode === 'highlight') {
      add({ kind: 'highlight', page: page - 1, rect: { x: 0.2 + offset, y: 0.2 + offset, w: 0.4, h: 0.03 }, color });
    } else {
      const y = 0.3 + offset;
      add({ kind: 'ink', page: page - 1, strokes: [[{ x: 0.2, y }, { x: 0.6, y }]], color, width: penWidth });
    }
  };

  const onItemKey = (e: React.KeyboardEvent, a: Item): void => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(a.id);
      return;
    }
    const step = e.shiftKey ? BIG_STEP : STEP;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    if (e.altKey && a.kind === 'highlight') {
      // Alt + arrows: resize a highlight.
      update(a.id, (x) =>
        x.kind === 'highlight'
          ? {
              ...x,
              rect: {
                ...x.rect,
                w: clamp(x.rect.w + d[0], 0.01, 1 - x.rect.x),
                h: clamp(x.rect.h + d[1], 0.005, 1 - x.rect.y),
              },
            }
          : x,
      );
    } else update(a.id, (x) => moved(x, d[0], d[1], shape));
  };

  const save = async (): Promise<void> => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    try {
      const bytes = await addAnnotations(doc.bytes, items, doc.file.name);
      const name = `${baseName(doc.file.name)}_annotated.pdf`;
      downloadBlob(pdfBlob(bytes), name);
      setOutput(pdfFile(pdfBlob(bytes), name));
      setSaved(name);
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not save the annotations.');
    } finally {
      setBusy(false);
    }
  };

  const shown = draft ? [...pageItems, draft] : pageItems;
  const markedPages = new Set(items.map((a) => a.page + 1));
  const W = source?.width ?? 1;
  const H = source?.height ?? 1;

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} />
      {error && <ErrorBanner message={error} />}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {!doc ? (
        loading ? (
          <div
            role="status"
            className="flex h-64 items-center justify-center gap-3 rounded-card border border-border bg-card text-sm text-muted-foreground"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Opening PDF…</span>
          </div>
        ) : (
          <DropZone
            onFilesAdded={(files) => files[0] && void load(files[0])}
            acceptedExtensions={['pdf']}
            maxFileSizeMB={MAX_PDF_MB}
            multiple={false}
            categoryName="a PDF"
          />
        )
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-label="Page" className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium text-foreground" title={doc.file.name}>
                {doc.file.name}
              </p>
              <div className="flex items-center gap-2">
                <PageNav page={page} count={doc.pdf.numPages} onChange={setPage} marked={markedPages} />
                <Button
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  aria-label="Open a different PDF"
                  title="Open a different PDF"
                  onClick={close}
                >
                  <FilePlus2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="rounded-btn bg-muted/50 p-3 sm:p-5">
              {source ? (
                <div
                  ref={stage}
                  className={cn(
                    'relative mx-auto touch-none select-none shadow-sm',
                    mode === 'note' ? 'cursor-copy' : 'cursor-crosshair',
                  )}
                  style={{ aspectRatio: `${W} / ${H}`, maxWidth: `min(100%, calc(70vh * ${W / H}))` }}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => {
                    drag.current = null;
                    setDraft(null);
                  }}
                >
                  <img src={source.url} alt={`Page ${page}`} draggable={false} className="block h-full w-full" />
                  <svg
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    viewBox={`0 0 ${W} ${H}`}
                    aria-hidden="true"
                  >
                    {shown.map((a) =>
                      a.kind === 'ink'
                        ? a.strokes.map((s, i) => (
                            <polyline
                              key={`${a.id}-${i}`}
                              points={s.map((p) => `${p.x * W},${p.y * H}`).join(' ')}
                              fill="none"
                              stroke={a.color}
                              strokeWidth={(a.width * W) / shape.ptWidth}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ))
                        : null,
                    )}
                  </svg>
                  {shown.map((a, i) => {
                    if (a.id === 0 && a.kind === 'ink') return null;
                    const b = boundsOf(a, shape);
                    const selected = a.id === selectedId;
                    const label = `${KIND_LABEL[a.kind]} ${i + 1}`;
                    const style = { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` };
                    return (
                      <button
                        key={a.id || 'draft'}
                        type="button"
                        ref={(el) => {
                          if (el) elements.current.set(a.id, el);
                          else elements.current.delete(a.id);
                        }}
                        aria-label={finePointer ? `${label}. Arrow keys move it, Delete removes it.` : label}
                        aria-pressed={selected}
                        tabIndex={a.id === 0 ? -1 : 0}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          setSelectedId(a.id);
                          if (a.kind === 'note') commentBoxes.current.get(a.id)?.focus();
                        }}
                        onFocus={() => setSelectedId(a.id)}
                        onKeyDown={(e) => onItemKey(e, a)}
                        className={cn(
                          'absolute rounded-[2px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          a.kind === 'highlight' && 'mix-blend-multiply',
                          // Drawings are picked from the list, so drawing over one still works.
                          a.kind === 'ink' && 'pointer-events-none bg-transparent',
                          selected && 'outline-dashed outline-1 outline-offset-2 outline-primary',
                        )}
                        style={{
                          ...style,
                          backgroundColor: a.kind === 'highlight' ? a.color : a.kind === 'note' ? a.color : undefined,
                          opacity: a.kind === 'highlight' ? 0.55 : 1,
                          border: a.kind === 'note' ? '1px solid rgba(0,0,0,0.55)' : undefined,
                        }}
                      >
                        {a.kind === 'note' && (
                          <MessageSquarePlus className="mx-auto h-3/5 w-3/5 text-neutral-800" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex h-64 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Drawing the page" />
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {finePointer
                ? mode === 'note'
                  ? 'Click where the comment goes, then type it on the right. Select a mark: arrow keys move it, Delete removes it.'
                  : mode === 'draw'
                    ? 'Drag to draw. Select a mark: arrow keys move it, Delete removes it.'
                    : 'Drag over the text to highlight it. Select a highlight: arrow keys move it, Alt + arrows resize it, Delete removes it.'
                : mode === 'note'
                  ? 'Tap where the comment goes, then type it below.'
                  : mode === 'draw'
                    ? 'Draw with your finger.'
                    : 'Drag your finger over the text to highlight it.'}
            </p>
          </section>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Mark up</h2>
              <div role="group" aria-label="Tool" className="grid grid-cols-3 gap-1.5">
                {TOOLS.map((t) => (
                  <Button
                    key={t.id}
                    type="button"
                    variant={mode === t.id ? 'secondary' : 'ghost'}
                    size="sm"
                    aria-pressed={mode === t.id}
                    className={cn('flex-col gap-1 py-1.5 h-auto', mode === t.id && 'ring-1 ring-primary')}
                    onClick={() => setMode(t.id)}
                  >
                    <t.icon className="h-4 w-4" aria-hidden="true" />
                    {t.label}
                  </Button>
                ))}
              </div>
              <div role="group" aria-label="Colour" className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Colour</span>
                {COLORS[mode].map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={color === c.value}
                    title={c.label}
                    onClick={() => setColors((prev) => ({ ...prev, [mode]: c.value }))}
                    className={cn(
                      'h-6 w-6 rounded-full border border-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      color === c.value && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                    )}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
              {mode === 'draw' && (
                <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  Pen
                  <select
                    value={penWidth}
                    onChange={(e) => setPenWidth(Number(e.target.value))}
                    className="h-8 rounded-input border border-input bg-background px-2 text-xs text-foreground"
                  >
                    {WIDTHS.map((w) => (
                      <option key={w.value} value={w.value}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="flex-1" disabled={!source} onClick={addWithKeyboard}>
                  Add {mode === 'note' ? 'comment' : mode === 'draw' ? 'line' : 'highlight'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="gap-1.5"
                  disabled={items.length === 0}
                  onClick={undo}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </Button>
              </div>
            </div>

            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">On page {page}</h2>
              {pageItems.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nothing on this page yet.</p>
              ) : (
                <ul aria-label="Annotations on this page" className="space-y-2">
                  {pageItems.map((a, i) => (
                    <li
                      key={a.id}
                      className={cn(
                        'space-y-1.5 rounded-btn border border-border p-2',
                        a.id === selectedId && 'border-primary',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          className="flex items-center gap-1.5 rounded text-left text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => elements.current.get(a.id)?.focus()}
                        >
                          <span className="h-3 w-3 rounded-full border border-black/20" style={{ backgroundColor: a.color }} aria-hidden="true" />
                          {KIND_LABEL[a.kind]} {i + 1}
                        </button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="iconSm"
                          aria-label={`Remove ${KIND_LABEL[a.kind].toLowerCase()} ${i + 1}`}
                          title="Remove"
                          onClick={() => remove(a.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      <label className="block">
                        <span className="sr-only">
                          {a.kind === 'note' ? 'Comment' : 'Comment (optional)'} for {KIND_LABEL[a.kind].toLowerCase()} {i + 1}
                        </span>
                        <textarea
                          ref={(el) => {
                            if (el) commentBoxes.current.set(a.id, el);
                            else commentBoxes.current.delete(a.id);
                          }}
                          rows={a.kind === 'note' ? 3 : 2}
                          maxLength={MAX_COMMENT_LENGTH}
                          value={a.comment ?? ''}
                          placeholder={a.kind === 'note' ? 'Type your comment' : 'Add a comment (optional)'}
                          onFocus={() => setSelectedId(a.id)}
                          onChange={(e) => update(a.id, (x) => ({ ...x, comment: e.target.value }))}
                          className="w-full resize-y rounded-input border border-input bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                {items.length} {items.length === 1 ? 'annotation' : 'annotations'} in all.
              </p>
            </div>

            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Save</h2>
              <Button
                type="button"
                className="w-full gap-1.5"
                disabled={busy || items.length === 0}
                onClick={() => void save()}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Save annotated PDF
              </Button>
              {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
              {saved && output && <ContinueWith file={output} from="annotate-pdf" />}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Annotations stay separate from the page content, so they can be edited or removed in Acrobat, Preview and
                other PDF readers. Comments show when you open or hover over the mark.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
