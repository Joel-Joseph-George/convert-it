import * as React from 'react';
import { Download, FilePlus2, Loader2, ScanSearch, Undo2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { EngineError } from '@/features/engines/types';
import type { FractionRect } from '@/features/engines/pdfGeometry';
import { parsePageRange } from '@/features/engines/pdf/common';
import { clampFraction, contentBounds, cropPages, padRect, unionRects } from '@/features/engines/pdf/crop';
import { CropStage } from '@/tools/image-editor/CropStage';
import { downloadBlob } from '@/tools/image-editor/render';
import { ContinueWith } from '@/tools/pdf-pages/ContinueWith';
import { pdfFile } from '@/tools/pdf-pages/openPdfIn';
import { baseName } from '@/tools/pdf-pages/pdfPages';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { useFinePointer } from '@/lib/device';
import { MAX_PDF_MB, stagePixels, pdfBlob, renderAtScale, renderAtWidth, useOpenedPdf, type OpenedPdf } from './pdfDoc';
import { PageNav } from './PageNav';

const STAGE_WIDTH = 900;
const FULL: FractionRect = { x: 0, y: 0, w: 1, h: 1 };
/** Space left around detected content, as a fraction of the page. */
const AUTO_PAD = 0.01;
/** Detection renders pages small: about 50 pixels per inch is plenty to find margins. */
const DETECT_SCALE = 50 / 72;

type Scope = 'all' | 'current' | 'range';
type Mode = 'manual' | 'auto';

const selectClass =
  'h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

async function detectPage(doc: OpenedPdf, pageNumber: number): Promise<FractionRect | null> {
  const canvas = await renderAtScale(doc.pdf, pageNumber, DETECT_SCALE);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return contentBounds(data, canvas.width, canvas.height);
}

/** Crop PDF: draw the crop on a page, or detect the white margins. */
export default function CropPdfPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const { doc, loading, error, setError, open, close } = useOpenedPdf();
  const finePointer = useFinePointer();
  const [page, setPage] = React.useState(1);
  const [source, setSource] = React.useState<HTMLCanvasElement | null>(null);
  const [crop, setCrop] = React.useState<FractionRect>(FULL);
  const [mode, setMode] = React.useState<Mode>('manual');
  const [scope, setScope] = React.useState<Scope>('all');
  const [range, setRange] = React.useState('');
  const [busy, setBusy] = React.useState<null | 'detect' | 'save'>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [output, setOutput] = React.useState<File | null>(null);
  const [announcement, setAnnouncement] = React.useState('');

  React.useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    void renderAtWidth(doc.pdf, page, stagePixels(STAGE_WIDTH)).then(
      (canvas) => !cancelled && setSource(canvas),
      () => !cancelled && setError('Could not draw this page.'),
    );
    return () => {
      cancelled = true;
    };
  }, [doc, page, setError]);

  const load = async (file: File): Promise<void> => {
    setSaved(null);
    const opened = await open(file);
    if (!opened) return;
    setPage(1);
    setSource(null);
    setCrop(FULL);
  };

  const count = doc?.pdf.numPages ?? 0;
  const pageIndices = (): number[] => {
    if (scope === 'current') return [page - 1];
    if (scope === 'range') return parsePageRange(range, count);
    return Array.from({ length: count }, (_, i) => i);
  };

  /** Detect margins on the pages in scope and draw their union, so nothing on any of them is cut. */
  const detect = async (): Promise<void> => {
    if (!doc) return;
    setBusy('detect');
    setError(null);
    try {
      const indices = pageIndices();
      if (indices.length === 0) {
        setError('Enter the pages to crop, like 1-3, 5.');
        return;
      }
      // Big documents: a sample of pages is enough to find the common margins.
      const step = Math.max(1, Math.ceil(indices.length / 40));
      const bounds: (FractionRect | null)[] = [];
      for (let i = 0; i < indices.length; i += step) bounds.push(await detectPage(doc, (indices[i] ?? 0) + 1));
      const found = unionRects(bounds);
      if (!found) {
        setAnnouncement('These pages look blank, so there are no margins to find.');
        return;
      }
      setCrop(clampFraction(padRect(found, AUTO_PAD)));
      setSaved(null);
      setAnnouncement('Margins found. Adjust the crop area if you like, then save.');
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not detect the margins.');
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<void> => {
    if (!doc) return;
    setBusy('save');
    setError(null);
    try {
      const indices = new Set(pageIndices());
      let perPage: Map<number, FractionRect | null> | null = null;
      if (mode === 'auto') {
        perPage = new Map();
        for (const i of indices) {
          const found = await detectPage(doc, i + 1);
          perPage.set(i, found ? padRect(found, AUTO_PAD) : null);
        }
      }
      const bytes = await cropPages(
        doc.bytes,
        (i) => (!indices.has(i) ? null : perPage ? (perPage.get(i) ?? null) : crop),
        doc.file.name,
      );
      const name = `${baseName(doc.file.name)}_cropped.pdf`;
      downloadBlob(pdfBlob(bytes), name);
      setOutput(pdfFile(pdfBlob(bytes), name));
      setSaved(name);
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not crop this PDF.');
    } finally {
      setBusy(null);
    }
  };

  const sourceUrl = React.useMemo(
    () => (mode === 'auto' && source ? source.toDataURL('image/png') : null),
    [mode, source],
  );
  const W = source?.width ?? 1;
  const H = source?.height ?? 1;
  const pixelCrop = { x: crop.x * W, y: crop.y * H, w: crop.w * W, h: crop.h * H };
  const edges = {
    left: crop.x,
    top: crop.y,
    right: 1 - crop.x - crop.w,
    bottom: 1 - crop.y - crop.h,
  };
  const setEdge = (edge: keyof typeof edges, percent: number): void => {
    const v = Math.min(Math.max(Number.isFinite(percent) ? percent / 100 : 0, 0), 0.9);
    const next = { ...edges, [edge]: v };
    setCrop(clampFraction({ x: next.left, y: next.top, w: 1 - next.left - next.right, h: 1 - next.top - next.bottom }));
    setSaved(null);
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
                <PageNav page={page} count={count} onChange={setPage} />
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
                mode === 'manual' ? (
                  <CropStage
                    source={source}
                    crop={pixelCrop}
                    ratio={null}
                    onCropChange={(r) => {
                      setCrop(clampFraction({ x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H }));
                      setSaved(null);
                    }}
                  />
                ) : (
                  <img
                    src={sourceUrl ?? ''}
                    alt={`Page ${page}`}
                    className="mx-auto max-h-[62vh] max-w-full shadow-sm"
                  />
                )
              ) : (
                <div className="flex h-64 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Drawing the page" />
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {mode === 'manual'
                ? finePointer
                  ? 'Drag the corners or edges of the crop area, or type how much to trim from each edge. Arrow keys move the area.'
                  : 'Drag the corners or edges of the crop area with your finger, or type how much to trim from each edge.'
                : 'Each page is trimmed to its own content when you save, keeping a small border.'}
            </p>
          </section>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Crop</h2>
              <label className="block space-y-1.5">
                <span className="text-xs text-muted-foreground">How</span>
                <select className={selectClass} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                  <option value="manual">The same crop on each page</option>
                  <option value="auto">Trim each page’s white margins</option>
                </select>
              </label>
              {mode === 'manual' && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full gap-1.5"
                    disabled={busy !== null}
                    onClick={() => void detect()}
                  >
                    {busy === 'detect' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ScanSearch className="h-4 w-4" />
                    )}
                    Detect white margins
                  </Button>
                  <fieldset className="grid grid-cols-2 gap-2">
                    <legend className="mb-1.5 text-xs text-muted-foreground">
                      Trim from each edge (% of the page)
                    </legend>
                    {(['left', 'right', 'top', 'bottom'] as const).map((edge) => (
                      <label key={edge} className="space-y-1">
                        <span className="text-[11px] capitalize text-muted-foreground">{edge}</span>
                        <input
                          type="number"
                          min={0}
                          max={90}
                          step={0.5}
                          value={Math.round(edges[edge] * 1000) / 10}
                          onChange={(e) => setEdge(edge, Number(e.target.value))}
                          className="h-8 w-full rounded-input border border-input bg-background px-2 text-xs text-foreground"
                        />
                      </label>
                    ))}
                  </fieldset>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="gap-1.5"
                    disabled={crop.x === 0 && crop.y === 0 && crop.w === 1 && crop.h === 1}
                    onClick={() => setCrop(FULL)}
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Reset crop
                  </Button>
                </>
              )}
            </div>

            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Save</h2>
              <label className="block space-y-1.5">
                <span className="text-xs text-muted-foreground">Pages to crop</span>
                <select className={selectClass} value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
                  <option value="all">All pages</option>
                  <option value="current">This page only</option>
                  <option value="range">Some pages</option>
                </select>
              </label>
              {scope === 'range' && (
                <label className="block space-y-1.5">
                  <span className="text-xs text-muted-foreground">Page numbers, e.g. 1-3, 5</span>
                  <input value={range} onChange={(e) => setRange(e.target.value)} className={selectClass} />
                </label>
              )}
              <Button type="button" className="w-full gap-1.5" disabled={busy !== null} onClick={() => void save()}>
                {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Save cropped PDF
              </Button>
              {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
              {saved && output && <ContinueWith file={output} from="crop-pdf" />}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Cropping hides what is outside the area; it stays in the file. To remove content for good, use Redact
                PDF.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
