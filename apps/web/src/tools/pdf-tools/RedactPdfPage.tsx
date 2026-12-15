import * as React from 'react';
import { AlertTriangle, Download, FilePlus2, Loader2, Plus, Trash2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { EngineError } from '@/features/engines/types';
import type { FractionRect } from '@/features/engines/pdfGeometry';
import { buildRedactedPdf, burnBoxes } from '@/features/engines/pdf/redact';
import { downloadBlob, formatBytes } from '@/tools/image-editor/render';
import { ContinueWith } from '@/tools/pdf-pages/ContinueWith';
import { pdfFile } from '@/tools/pdf-pages/openPdfIn';
import { baseName } from '@/tools/pdf-pages/pdfPages';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { useFinePointer } from '@/lib/device';
import { defaultArea, type Rect, type RedactArea } from '@/tools/redact/geometry';
import { RedactStage } from '@/tools/redact/RedactStage';
import { canvasBytes, MAX_PDF_MB, stagePixels, pdfBlob, renderAtScale, renderAtWidth, useOpenedPdf } from './pdfDoc';
import { PageNav } from './PageNav';

const STAGE_WIDTH = 900;
const QUALITY: Record<string, { dpi: number; label: string }> = {
  standard: { dpi: 150, label: 'Standard (150 dpi)' },
  high: { dpi: 220, label: 'High (220 dpi)' },
};

interface Box extends FractionRect {
  id: number;
}

const selectClass =
  'h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

/** Redact PDF: draw boxes; the pages with boxes are rebuilt as images with the boxes burned in. */
export default function RedactPdfPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const { doc, loading, error, setError, open, close } = useOpenedPdf();
  const finePointer = useFinePointer();
  const [page, setPage] = React.useState(1);
  const [source, setSource] = React.useState<HTMLCanvasElement | null>(null);
  const [boxes, setBoxes] = React.useState<Map<number, Box[]>>(new Map());
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [quality, setQuality] = React.useState('standard');
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [output, setOutput] = React.useState<File | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const nextId = React.useRef(1);
  const areaRefs = React.useRef(new Map<number, HTMLDivElement>());
  const focusAfterRender = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    setSource(null);
    void renderAtWidth(doc.pdf, page, stagePixels(STAGE_WIDTH)).then(
      (canvas) => !cancelled && setSource(canvas),
      () => !cancelled && setError('Could not draw this page.'),
    );
    return () => {
      cancelled = true;
    };
  }, [doc, page, setError]);

  const pageBoxes = boxes.get(page - 1) ?? [];
  React.useEffect(() => {
    const id = focusAfterRender.current;
    if (id === null) return;
    focusAfterRender.current = null;
    areaRefs.current.get(id)?.focus();
  }, [boxes, source]);

  const load = async (file: File): Promise<void> => {
    setSaved(null);
    const opened = await open(file);
    if (!opened) return;
    setPage(1);
    setBoxes(new Map());
    setSelectedId(null);
  };

  const W = source?.width ?? 1;
  const H = source?.height ?? 1;
  const areas: RedactArea[] = pageBoxes.map((b) => ({
    id: b.id,
    x: b.x * W,
    y: b.y * H,
    w: b.w * W,
    h: b.h * H,
    effect: 'black',
  }));

  const updatePage = (fn: (list: Box[]) => Box[]): void => {
    setBoxes((prev) => {
      const next = new Map(prev);
      const list = fn(prev.get(page - 1) ?? []);
      if (list.length) next.set(page - 1, list);
      else next.delete(page - 1);
      return next;
    });
    setSaved(null);
  };

  const addBox = (rect?: Rect): void => {
    if (!source) return;
    const r = rect ?? defaultArea(W, H, pageBoxes.length);
    const id = nextId.current++;
    updatePage((list) => [...list, { id, x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H }]);
    setSelectedId(id);
    focusAfterRender.current = id;
    setAnnouncement(`Box ${pageBoxes.length + 1} added on page ${page}.`);
  };

  const changeBox = (id: number, r: Rect): void => {
    updatePage((list) => list.map((b) => (b.id === id ? { id, x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H } : b)));
  };

  const removeBox = (id: number): void => {
    const index = pageBoxes.findIndex((b) => b.id === id);
    const rest = pageBoxes.filter((b) => b.id !== id);
    updatePage(() => rest);
    const next = rest[Math.min(index, rest.length - 1)];
    setSelectedId(next?.id ?? null);
    if (next) focusAfterRender.current = next.id;
    setAnnouncement(`Box removed. ${rest.length} left on page ${page}.`);
  };

  const totalBoxes = [...boxes.values()].reduce((n, list) => n + list.length, 0);
  const markedPages = new Set([...boxes.keys()].map((i) => i + 1));

  const save = async (): Promise<void> => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      const scale = (QUALITY[quality]?.dpi ?? 150) / 72;
      const redactions = new Map(
        [...boxes.entries()].map(([i, list]) => [i, list.map(({ x, y, w, h }) => ({ x, y, w, h }))]),
      );
      const { bytes, redactedPages } = await buildRedactedPdf(
        doc.bytes,
        redactions,
        async (index, pageBoxesToBurn) => {
          const canvas = await renderAtScale(doc.pdf, index + 1, scale);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas is unavailable in this browser.');
          burnBoxes(ctx, pageBoxesToBurn, canvas.width, canvas.height);
          const jpg = await canvasBytes(canvas, 'image/jpeg', 0.9);
          canvas.width = 0;
          canvas.height = 0;
          return { bytes: jpg, kind: 'jpg' };
        },
        { onProgress: (f) => setProgress(Math.round(f * 100)) },
        doc.file.name,
      );
      const name = `${baseName(doc.file.name)}_redacted.pdf`;
      const blob = pdfBlob(bytes);
      downloadBlob(blob, name);
      setOutput(pdfFile(blob, name));
      setSaved(
        `${name} · ${formatBytes(blob.size)} · ${redactedPages} ${redactedPages === 1 ? 'page' : 'pages'} redacted`,
      );
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not redact this PDF.');
    } finally {
      setBusy(false);
    }
  };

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
            <div className="relative rounded-btn bg-muted/50 p-3 sm:p-5">
              {source ? (
                <RedactStage
                  source={source}
                  areas={areas}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onChange={changeBox}
                  onDraw={(r) => addBox(r)}
                  onRemove={removeBox}
                  areaRefs={areaRefs}
                />
              ) : (
                <div className="flex h-64 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Drawing the page" />
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {finePointer
                ? 'Drag on the page to draw a box, or use Add box. Select a box: arrow keys move it, Shift + arrows resize it, Delete removes it.'
                : 'Draw a box with your finger, or use Add box. Tap a box to select it, then drag it or its corners; remove it from the list.'}
            </p>
          </section>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Boxes on page {page}
              </h2>
              <Button
                type="button"
                variant="outline"
                className="w-full gap-1.5"
                disabled={!source}
                onClick={() => addBox()}
              >
                <Plus className="h-4 w-4" />
                Add box
              </Button>
              {pageBoxes.length === 0 ? (
                <p className="text-xs text-muted-foreground">No boxes on this page.</p>
              ) : (
                <ul aria-label="Redaction boxes" className="divide-y divide-border rounded-btn border border-border">
                  {pageBoxes.map((box, i) => (
                    <li key={box.id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                      <button
                        type="button"
                        className="rounded text-left text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => areaRefs.current.get(box.id)?.focus()}
                      >
                        Box {i + 1}
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Remove box ${i + 1}`}
                        title="Remove"
                        onClick={() => removeBox(box.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                {totalBoxes} {totalBoxes === 1 ? 'box' : 'boxes'} on {markedPages.size}{' '}
                {markedPages.size === 1 ? 'page' : 'pages'} in all.
              </p>
            </div>

            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Save</h2>
              <div className="flex gap-2 rounded-btn border border-warning/40 bg-warning/10 p-2.5 text-xs leading-relaxed text-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                <p>
                  Pages with boxes are rebuilt as images, so what is under the boxes is gone for good.{' '}
                  <strong className="font-semibold">Those pages lose their selectable, searchable text.</strong> Other
                  pages stay as they are.
                </p>
              </div>
              <label className="block space-y-1.5">
                <span className="text-xs text-muted-foreground">Image quality of redacted pages</span>
                <select className={selectClass} value={quality} onChange={(e) => setQuality(e.target.value)}>
                  {Object.entries(QUALITY).map(([value, q]) => (
                    <option key={value} value={value}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                className="w-full gap-1.5"
                disabled={busy || totalBoxes === 0}
                onClick={() => void save()}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {busy ? `Redacting… ${progress}%` : 'Save redacted PDF'}
              </Button>
              {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
              {saved && output && <ContinueWith file={output} from="redact-pdf" />}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                The saved PDF is a new file: the original’s metadata, bookmarks, attachments and form are not copied.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
