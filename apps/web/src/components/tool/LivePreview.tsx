import * as React from 'react';
import type { CanvasRender } from '@/features/engines/image/pipeline';

type Values = Record<string, string | number | boolean>;

/** Wait this long after the last change before drawing again (sliders fire on every step). */
const DEBOUNCE_MS = 120;

/**
 * A live preview for photo tools: the first queued photo drawn with the
 * current settings, on a small copy so it keeps up with the sliders. The
 * saved files are made from the full-size photos with the same code.
 */
export function LivePreview({
  file,
  options,
  loadRender,
  count,
}: {
  file: File;
  options: Values;
  loadRender: () => Promise<CanvasRender>;
  count: number;
}): React.ReactElement {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [source, setSource] = React.useState<{ file: File; canvas: HTMLCanvasElement } | null>(null);
  const [render, setRender] = React.useState<{ fn: CanvasRender } | null>(null);
  const [error, setError] = React.useState('');
  const [size, setSize] = React.useState<{ width: number; height: number } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void loadRender().then(
      (fn) => {
        if (!cancelled) setRender({ fn });
      },
      () => {
        if (!cancelled) setError('The preview could not load. Check your connection and reload the page.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadRender]);

  // Decode a small copy of the photo once per file.
  React.useEffect(() => {
    let cancelled = false;
    setSource(null);
    setSize(null);
    void (async () => {
      try {
        const { decodeToCanvas, resizeCanvas } = await import('@/features/engines/image/canvas');
        const { PREVIEW_SIDE } = await import('@/features/engines/image/pipeline');
        const full = await decodeToCanvas(file);
        const k = Math.min(1, PREVIEW_SIDE / Math.max(full.width, full.height));
        const small = k < 1 ? resizeCanvas(full, Math.max(1, Math.round(full.width * k)), Math.max(1, Math.round(full.height * k))) : full;
        if (!cancelled) setSource({ file, canvas: small });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'This photo could not be opened.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const key = JSON.stringify(options);
  React.useEffect(() => {
    if (!source || !render) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const out = await render.fn(source.canvas, JSON.parse(key) as Values, true);
          const shown = canvasRef.current;
          if (cancelled || !shown) return;
          shown.width = out.width;
          shown.height = out.height;
          const c2d = shown.getContext('2d');
          if (!c2d) throw new Error('Canvas is unavailable in this browser.');
          c2d.clearRect(0, 0, out.width, out.height);
          c2d.drawImage(out, 0, 0);
          setSize({ width: out.width, height: out.height });
          setError('');
        } catch (err) {
          if (cancelled) return;
          // Hide the last good preview so it isn't mistaken for the current settings.
          setSize(null);
          setError(err instanceof Error ? err.message : 'The preview could not be drawn.');
        }
      })();
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, render, key]);

  return (
    <section aria-label="Preview" className="space-y-2 rounded-card border border-border bg-card p-4" data-testid="live-preview">
      <h2 className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        <span>Preview</span>
        <span className="min-w-0 truncate normal-case tracking-normal">
          {file.name}
          {count > 1 ? ` · the same settings apply to all ${count} images` : ''}
        </span>
      </h2>
      <div className="flex min-h-24 items-center justify-center rounded-btn bg-muted/40">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`${file.name} with the current settings`}
          className={`block h-auto max-h-[60vh] w-auto max-w-full ${size ? '' : 'hidden'}`}
          style={size ? { aspectRatio: `${size.width} / ${size.height}` } : undefined}
        />
        {!size && !error && (
          <p role="status" className="py-8 text-xs text-muted-foreground">
            Drawing the preview…
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
