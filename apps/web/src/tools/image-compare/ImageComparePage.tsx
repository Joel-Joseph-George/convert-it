import * as React from 'react';
import { ArrowLeftRight, Download, Loader2, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { downloadBlob } from '@/tools/image-editor/render';
import { baseNameOf, context2d, decodeToCanvas, encodeCanvas, makeCanvas, resizeCanvas } from '@/features/engines/image/canvas';
import { fitScale } from '@/features/engines/image/limits';
import { describeDiff, diffImages } from '@/features/engines/image/compare';

const ACCEPTED = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif', 'gif', 'bmp'];
const MAX_FILE_MB = 50;
/** Pictures are compared at up to this many pixels: plenty for spotting changes, and quick. */
const COMPARE_PIXELS = 12_000_000;
/** Previews are drawn at most this wide. */
const PREVIEW_SIDE = 1600;

type View = 'slider' | 'side' | 'difference';

interface Slot {
  name: string;
  canvas: HTMLCanvasElement;
}

function useObjectUrl(blob: Blob | null): string {
  const [url, setUrl] = React.useState('');
  React.useEffect(() => {
    if (!blob) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

async function previewBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const k = Math.min(1, PREVIEW_SIDE / Math.max(canvas.width, canvas.height));
  const small = k < 1 ? resizeCanvas(canvas, canvas.width * k, canvas.height * k) : canvas;
  return encodeCanvas(small, 'png');
}

/** Both pictures at the same, comparable size: A's shape, within COMPARE_PIXELS; B is stretched to it. */
function alignPair(a: HTMLCanvasElement, b: HTMLCanvasElement): [HTMLCanvasElement, HTMLCanvasElement] {
  const k = fitScale(a.width, a.height, Infinity, COMPARE_PIXELS);
  const w = Math.max(1, Math.round(a.width * k));
  const h = Math.max(1, Math.round(a.height * k));
  const scaledA = k < 1 ? resizeCanvas(a, w, h) : a;
  const scaledB = b.width === w && b.height === h ? b : resizeCanvas(b, w, h);
  return [scaledA, scaledB];
}

/** Image compare: two pictures with a slider, side by side, or a picture of what differs. */
export default function ImageComparePage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [slots, setSlots] = React.useState<[Slot | null, Slot | null]>([null, null]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [view, setView] = React.useState<View>('slider');
  const [position, setPosition] = React.useState(50);
  const [threshold, setThreshold] = React.useState(16);
  const [previews, setPreviews] = React.useState<[Blob | null, Blob | null]>([null, null]);
  const [diff, setDiff] = React.useState<{ blob: Blob; summary: string } | null>(null);

  const [a, b] = slots;
  const pair = React.useMemo(() => (a && b ? alignPair(a.canvas, b.canvas) : null), [a, b]);
  const sizeDiffers = !!a && !!b && (a.canvas.width !== b.canvas.width || a.canvas.height !== b.canvas.height);

  React.useEffect(() => {
    let live = true;
    void Promise.all([
      pair ? previewBlob(pair[0]) : a ? previewBlob(a.canvas) : Promise.resolve(null),
      pair ? previewBlob(pair[1]) : b ? previewBlob(b.canvas) : Promise.resolve(null),
    ])
      .then((next) => live && setPreviews(next))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : 'The preview could not be drawn.'));
    return () => {
      live = false;
    };
  }, [a, b, pair]);

  React.useEffect(() => {
    setDiff(null);
    if (!pair || view !== 'difference') return;
    let live = true;
    const timer = window.setTimeout(() => {
      const [ca, cb] = pair;
      const da = context2d(ca, true).getImageData(0, 0, ca.width, ca.height).data;
      const db = context2d(cb, true).getImageData(0, 0, cb.width, cb.height).data;
      const result = diffImages(da, db, threshold);
      const out = makeCanvas(ca.width, ca.height);
      context2d(out).putImageData(new ImageData(result.data, ca.width, ca.height), 0, 0);
      encodeCanvas(out, 'png')
        .then((blob) => live && setDiff({ blob, summary: describeDiff(result.changed, result.total) }))
        .catch((err: unknown) => live && setError(err instanceof Error ? err.message : 'The difference image could not be made.'));
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [pair, view, threshold]);

  const addFiles = async (files: File[]): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      let next: [Slot | null, Slot | null] = [...slots];
      for (const file of files.slice(0, 2)) {
        const slot = { name: file.name, canvas: await decodeToCanvas(file) };
        if (!next[0]) next = [slot, next[1]];
        else if (!next[1]) next = [next[0], slot];
        else next = [next[0], slot];
      }
      setSlots(next);
      if (files.length > 2) setError(`Two images are compared at a time, so ${files.length - 2} of the ${files.length} you chose ${files.length === 3 ? 'was' : 'were'} left out.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That image could not be opened.');
    } finally {
      setLoading(false);
    }
  };

  // Dragging on the picture moves the slider too (the range input below is the keyboard control).
  const moveTo = (e: React.PointerEvent<HTMLDivElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) setPosition(Math.round(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100))));
  };

  const [urlA, urlB] = [useObjectUrl(previews[0]), useObjectUrl(previews[1])];
  const diffUrl = useObjectUrl(diff?.blob ?? null);
  const aspect = pair ? `${pair[0].width} / ${pair[0].height}` : undefined;

  const views: { value: View; label: string }[] = [
    { value: 'slider', label: 'Slider' },
    { value: 'side', label: 'Side by side' },
    { value: 'difference', label: 'Difference' },
  ];

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category="image" categoryLabel="Images" />

      {error && <ErrorBanner message={error} />}

      <div className="grid gap-3 sm:grid-cols-2">
        {([0, 1] as const).map((i) => {
          const slot = slots[i];
          const label = i === 0 ? 'Image A (before)' : 'Image B (after)';
          return (
            <div key={i} className="flex items-center justify-between gap-2 rounded-card border border-border bg-card px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">{label}</p>
                <p className="truncate text-sm font-medium text-foreground" title={slot?.name}>
                  {slot ? slot.name : 'Not chosen yet'}
                </p>
                {slot && (
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {slot.canvas.width} × {slot.canvas.height} px
                  </p>
                )}
              </div>
              {slot && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2"
                  aria-label={`Remove ${label}`}
                  onClick={() => setSlots((s) => (i === 0 ? [null, s[1]] : [s[0], null]))}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {loading ? (
        <div role="status" className="flex h-24 items-center justify-center gap-2 rounded-card border border-border bg-card text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Opening image…
        </div>
      ) : (
        <DropZone
          onFilesAdded={(files) => void addFiles(files)}
          acceptedExtensions={ACCEPTED}
          maxFileSizeMB={MAX_FILE_MB}
          multiple
          compact={!!a}
          categoryName={a ? 'images' : 'two images'}
        />
      )}

      {pair && (
        <section aria-label="Comparison" className="space-y-4 rounded-card border border-border bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-muted-foreground">View</legend>
              <div className="inline-grid grid-cols-3 gap-1 rounded-btn border border-border bg-muted/40 p-1">
                {views.map((v) => (
                  <label
                    key={v.value}
                    className={cn(
                      'cursor-pointer rounded px-3 py-1.5 text-center text-xs transition-colors focus-within:ring-2 focus-within:ring-ring',
                      view === v.value ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <input type="radio" name="compare-view" value={v.value} checked={view === v.value} onChange={() => setView(v.value)} className="sr-only" />
                    {v.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setSlots(([x, y]) => [y, x])}>
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Swap A and B
            </Button>
          </div>

          {sizeDiffers && (
            <p className="rounded-btn border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              The images are different sizes, so B is stretched to A’s size to compare them.
            </p>
          )}

          {view === 'slider' && urlA && urlB && (
            <div className="space-y-2">
              <div
                className="relative mx-auto w-full max-w-4xl cursor-ew-resize touch-none select-none overflow-hidden rounded-btn border border-border bg-muted"
                style={{ aspectRatio: aspect }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  moveTo(e);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(e);
                }}
              >
                <img src={urlA} alt={`Image A: ${a?.name ?? ''}`} draggable={false} className="absolute inset-0 h-full w-full object-fill" />
                <img
                  src={urlB}
                  alt={`Image B: ${b?.name ?? ''}`}
                  draggable={false}
                  className="absolute inset-0 h-full w-full object-fill"
                  style={{ clipPath: `inset(0 0 0 ${position}%)` }}
                />
                <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={{ left: `${position}%` }} />
                <span aria-hidden className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">A</span>
                <span aria-hidden className="absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">B</span>
              </div>
              <div className="mx-auto flex max-w-4xl items-center gap-3">
                <label htmlFor="compare-position" className="shrink-0 text-xs font-medium text-muted-foreground">
                  Slider position
                </label>
                <input
                  id="compare-position"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={position}
                  onChange={(e) => setPosition(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary"
                />
                <span className="w-10 text-right font-mono text-xs text-muted-foreground">{position}%</span>
              </div>
            </div>
          )}

          {view === 'side' && urlA && urlB && (
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { url: urlA, label: 'A', name: a?.name },
                { url: urlB, label: 'B', name: b?.name },
              ].map((p) => (
                <figure key={p.label} className="space-y-1">
                  <img src={p.url} alt={`Image ${p.label}: ${p.name ?? ''}`} className="w-full rounded-btn border border-border bg-muted object-contain" style={{ aspectRatio: aspect }} />
                  <figcaption className="truncate text-center text-[11px] text-muted-foreground">
                    {p.label} · {p.name}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          {view === 'difference' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="compare-threshold" className="text-xs font-medium text-muted-foreground">
                  Ignore differences up to
                </label>
                <input
                  id="compare-threshold"
                  type="range"
                  min={0}
                  max={128}
                  step={1}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="h-1.5 min-w-32 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary"
                />
                <span className="w-10 text-right font-mono text-xs text-muted-foreground">{threshold}</span>
              </div>
              <p aria-live="polite" className="text-sm text-foreground" data-testid="diff-summary">
                {diff ? diff.summary : 'Comparing…'}
              </p>
              {diffUrl && (
                <img
                  src={diffUrl}
                  alt="Difference: changed pixels in pink over a faded copy of image A"
                  className="mx-auto w-full max-w-4xl rounded-btn border border-border bg-muted object-contain"
                  style={{ aspectRatio: aspect }}
                />
              )}
              <Button
                type="button"
                className="gap-1.5"
                disabled={!diff}
                onClick={() => diff && downloadBlob(diff.blob, `${baseNameOf(a?.name ?? 'a')}_vs_${baseNameOf(b?.name ?? 'b')}_diff.png`)}
              >
                <Download className="h-4 w-4" />
                Download difference image
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
