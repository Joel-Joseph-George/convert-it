import * as React from 'react';
import { PDFDocument } from 'pdf-lib';
import { Download, Loader2, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { changeLabel, diffPixels } from '@/features/engines/pdf/compare';
import { compareTexts, countChanges, type DiffPart } from '@/tools/instant/textDiff';
import { InstantResult } from '@/tools/instant/results';
import { downloadBlob } from '@/tools/image-editor/render';
import { baseName } from '@/tools/pdf-pages/pdfPages';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { cn } from '@/lib/utils';
import {
  canvasBytes,
  lowMemoryDevice,
  MAX_PDF_MB,
  pageTexts,
  pdfBlob,
  renderAtScale,
  useOpenedPdf,
  type OpenedPdf,
} from './pdfDoc';

/** Pixels per point for the comparison renders (90 dpi): enough to see a changed word. Phones use less. */
const SCALE = 1.25;
const LOW_MEMORY_SCALE = 0.85;
const MAX_PAGES = 300;
const LOW_MEMORY_MAX_PAGES = 80;

type Status = 'same' | 'changed' | 'only-original' | 'only-changed';

interface PageResult {
  page: number;
  status: Status;
  changed: string;
  original: string | null;
  updated: string | null;
  diff: string | null;
  /** The overlay as a JPEG, for the report PDF. */
  diffJpg: Uint8Array | null;
  diffSize: [number, number];
}

interface Comparison {
  pages: PageResult[];
  text: DiffPart[];
  added: number;
  removed: number;
  truncated: boolean;
  maxPages: number;
}

/** A canvas as a JPEG or PNG object URL; the canvas is emptied afterwards to give its memory back. */
async function imageUrl(canvas: HTMLCanvasElement, type: 'image/jpeg' | 'image/png'): Promise<string> {
  const bytes = await canvasBytes(canvas, type, 0.8);
  return URL.createObjectURL(new Blob([bytes.slice().buffer], { type }));
}

function release(...canvases: (HTMLCanvasElement | null)[]): void {
  for (const c of canvases) {
    if (!c) continue;
    c.width = 0;
    c.height = 0;
  }
}

async function comparePage(a: OpenedPdf, b: OpenedPdf, n: number, scale: number): Promise<PageResult> {
  const inA = n <= a.pdf.numPages;
  const inB = n <= b.pdf.numPages;
  const ca = inA ? await renderAtScale(a.pdf, n, scale) : null;
  const cb = inB ? await renderAtScale(b.pdf, n, scale) : null;
  const pixels = (c: HTMLCanvasElement) => ({
    data: (c.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, c.width, c.height).data,
    width: c.width,
    height: c.height,
  });
  const empty = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
  const result = diffPixels(ca ? pixels(ca) : empty, cb ? pixels(cb) : empty);
  const overlay = document.createElement('canvas');
  overlay.width = Math.max(1, result.width);
  overlay.height = Math.max(1, result.height);
  overlay.getContext('2d')?.putImageData(new ImageData(result.overlay, result.width, result.height), 0, 0);
  const status: Status = !inA ? 'only-changed' : !inB ? 'only-original' : result.changed > 0 ? 'changed' : 'same';
  const out: PageResult = {
    page: n,
    status,
    changed: changeLabel(result.changed, result.total),
    original: ca ? await imageUrl(ca, 'image/jpeg') : null,
    updated: cb ? await imageUrl(cb, 'image/jpeg') : null,
    diff: status === 'same' ? null : await imageUrl(overlay, 'image/png'),
    diffJpg: status === 'same' ? null : await canvasBytes(overlay, 'image/jpeg', 0.85),
    diffSize: [overlay.width / scale, overlay.height / scale],
  };
  release(ca, cb, overlay);
  return out;
}

/** Compare PDFs: page images side by side with the changed pixels in red, plus a text comparison. */
export default function ComparePdfPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const original = useOpenedPdf();
  const changed = useOpenedPdf();
  const [result, setResult] = React.useState<Comparison | null>(null);
  const [progress, setProgress] = React.useState<string | null>(null);
  const [onlyChanges, setOnlyChanges] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const a = original.doc;
  const b = changed.doc;

  React.useEffect(() => {
    setResult(null);
    setProgress(null);
    if (!a || !b) return;
    let cancelled = false;
    const pages: PageResult[] = [];
    const low = lowMemoryDevice();
    const maxPages = low ? LOW_MEMORY_MAX_PAGES : MAX_PAGES;
    void (async () => {
      setError(null);
      try {
        const total = Math.min(maxPages, Math.max(a.pdf.numPages, b.pdf.numPages));
        for (let n = 1; n <= total; n++) {
          if (cancelled) return;
          setProgress(`Comparing page ${n} of ${total}…`);
          const done = await comparePage(a, b, n, low ? LOW_MEMORY_SCALE : SCALE);
          if (cancelled) {
            // Cleanup has already run: this page's images would never be freed.
            for (const url of [done.original, done.updated, done.diff]) if (url) URL.revokeObjectURL(url);
            return;
          }
          pages.push(done);
        }
        setProgress('Comparing the text…');
        const [ta, tb] = await Promise.all([pageTexts(a.pdf, maxPages), pageTexts(b.pdf, maxPages)]);
        const text = compareTexts(ta.join('\n\n'), tb.join('\n\n'), {
          mode: 'words',
          ignoreCase: false,
          ignoreWhitespace: true,
        });
        const counts = countChanges(text, 'words');
        if (!cancelled) {
          setResult({
            pages,
            text,
            ...counts,
            truncated: Math.max(a.pdf.numPages, b.pdf.numPages) > maxPages,
            maxPages,
          });
        }
      } catch {
        if (!cancelled) setError('Could not compare these PDFs.');
      } finally {
        if (!cancelled) setProgress(null);
      }
    })();
    return () => {
      cancelled = true;
      // Give the page images' memory back when the files change or the page closes.
      for (const p of pages) for (const url of [p.original, p.updated, p.diff]) if (url) URL.revokeObjectURL(url);
    };
  }, [a, b]);

  const downloadReport = async (): Promise<void> => {
    if (!result || !a || !b) return;
    const doc = await PDFDocument.create();
    doc.setTitle(`Differences: ${a.file.name} and ${b.file.name}`);
    for (const p of result.pages) {
      if (p.status === 'same' || !p.diffJpg) continue;
      const image = await doc.embedJpg(p.diffJpg);
      const [w, h] = p.diffSize;
      doc.addPage([w, h]).drawImage(image, { x: 0, y: 0, width: w, height: h });
    }
    if (doc.getPageCount() === 0) return;
    downloadBlob(pdfBlob(await doc.save()), `${baseName(a.file.name)}_vs_${baseName(b.file.name)}_differences.pdf`);
  };

  const differing = result?.pages.filter((p) => p.status !== 'same') ?? [];
  const shown = result ? (onlyChanges ? differing : result.pages) : [];

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} />
      {[error, original.error, changed.error].filter(Boolean).map((message) => (
        <ErrorBanner key={message} message={message as string} />
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        <FileSlot label="Original PDF" state={original} />
        <FileSlot label="Changed PDF" state={changed} />
      </div>

      {progress && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-card border border-border bg-card p-4 text-sm text-muted-foreground"
        >
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          {progress}
        </div>
      )}

      {result && (
        <>
          <section
            aria-label="Summary"
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card p-4"
          >
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                {differing.length === 0
                  ? 'The pages look the same.'
                  : `${differing.length} of ${result.pages.length} ${result.pages.length === 1 ? 'page differs' : 'pages differ'}.`}
              </p>
              <p className="text-xs text-muted-foreground">
                Text: {result.added} {result.added === 1 ? 'word' : 'words'} added, {result.removed} removed.
                {result.truncated && ` Only the first ${result.maxPages} pages were compared.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={onlyChanges}
                  onChange={(e) => setOnlyChanges(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                Only pages with changes
              </label>
              <Button
                type="button"
                size="sm"
                className="gap-1.5"
                disabled={differing.length === 0}
                onClick={() => void downloadReport()}
              >
                <Download className="h-3.5 w-3.5" />
                Download differences (PDF)
              </Button>
            </div>
          </section>

          {shown.length > 0 && (
            <ol aria-label="Pages" className="space-y-4">
              {shown.map((p) => (
                <li key={p.page} className="space-y-2 rounded-card border border-border bg-card p-3 sm:p-4">
                  <p className="text-xs font-medium text-foreground">
                    Page {p.page}{' '}
                    <span
                      className={cn('font-normal', p.status === 'same' ? 'text-muted-foreground' : 'text-destructive')}
                    >
                      {p.status === 'same'
                        ? '· no changes'
                        : p.status === 'changed'
                          ? `· ${p.changed} of the page changed`
                          : p.status === 'only-original'
                            ? '· only in the original'
                            : '· only in the changed PDF'}
                    </span>
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Figure caption="Original" src={p.original} alt={`Page ${p.page} of the original`} />
                    <Figure caption="Changed" src={p.updated} alt={`Page ${p.page} of the changed PDF`} />
                    <Figure caption="Differences in red" src={p.diff} alt={`Differences on page ${p.page}`} />
                  </div>
                </li>
              ))}
            </ol>
          )}

          {result.added + result.removed > 0 ? (
            <InstantResult output={{ kind: 'diff', label: 'Text differences', parts: result.text }} />
          ) : (
            <p className="rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">
              The text is the same in both PDFs.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function FileSlot({ label, state }: { label: string; state: ReturnType<typeof useOpenedPdf> }): React.ReactElement {
  return (
    <section aria-label={label} className="space-y-2">
      <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</h2>
      {state.doc ? (
        <div className="flex items-center justify-between gap-2 rounded-card border border-border bg-card px-3 py-2.5 text-sm">
          <span className="min-w-0 truncate text-foreground" title={state.doc.file.name}>
            {state.doc.file.name}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[11px] text-muted-foreground">
              {state.doc.pdf.numPages} {state.doc.pdf.numPages === 1 ? 'page' : 'pages'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="iconSm"
              aria-label={`Remove the ${label.toLowerCase()}`}
              title="Remove"
              onClick={state.close}
            >
              <X className="h-4 w-4" />
            </Button>
          </span>
        </div>
      ) : state.loading ? (
        <div
          role="status"
          className="flex h-24 items-center justify-center gap-2 rounded-card border border-border bg-card text-sm text-muted-foreground"
        >
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Opening…
        </div>
      ) : (
        <DropZone
          onFilesAdded={(files) => files[0] && void state.open(files[0])}
          acceptedExtensions={['pdf']}
          maxFileSizeMB={MAX_PDF_MB}
          multiple={false}
          categoryName={`the ${label.replace(' PDF', '').toLowerCase()} PDF`}
        />
      )}
    </section>
  );
}

function Figure({ caption, src, alt }: { caption: string; src: string | null; alt: string }): React.ReactElement {
  return (
    <figure className="space-y-1">
      <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-[6px] bg-muted/50">
        {src ? (
          <img src={src} alt={alt} className="max-h-full max-w-full shadow-sm" />
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </div>
      <figcaption className="text-[11px] text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}
