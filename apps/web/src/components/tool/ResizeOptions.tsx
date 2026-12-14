import * as React from 'react';
import { Link2, Link2Off, Sliders } from 'lucide-react';
import { checkInputSize } from '@/features/engines/image/limits';
import {
  describeResize,
  pairedSide,
  readResizeSettings,
  resizeProblem,
  type ResizeSide,
} from '@/features/engines/image/resize';
import { cn } from '@/lib/utils';

type Values = Record<string, string | number | boolean>;

export interface ResizeOptionsProps {
  values: Values;
  /** Several options can change at once (width and the paired height). */
  onPatch: (patch: Values) => void;
  /** The first queued image: its size fills in the pixel fields and the preview. */
  source?: File;
  /** How many images will be resized, for the batch note. */
  count?: number;
  idPrefix?: string;
  className?: string;
}

/** The picture's size as the engine sees it (EXIF rotation applied). */
function useImageSize(file: File | undefined): { width: number; height: number } | null {
  const [size, setSize] = React.useState<{ width: number; height: number } | null>(null);
  React.useEffect(() => {
    setSize(null);
    if (!file || typeof createImageBitmap !== 'function') return;
    let live = true;
    void (async () => {
      try {
        await checkInputSize(file);
        const bitmap = await createImageBitmap(file);
        if (live) setSize({ width: bitmap.width, height: bitmap.height });
        bitmap.close();
      } catch {
        // Not readable here: the engine reports it when converting.
      }
    })();
    return () => {
      live = false;
    };
  }, [file]);
  return size;
}

const inputClass =
  'h-9 w-full rounded-btn border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring [@media(pointer:coarse)]:text-base';

/** "1200" from 1200, "" from 0, so a cleared field stays empty while typing. */
const shown = (n: number): string => (Number.isFinite(n) && n !== 0 ? String(n) : '');

/** Typed text to a number: "" and anything that isn't a number become 0 (invalid, reported below). */
function parseField(raw: string): number {
  if (raw.trim() === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Resize Image options: Percentage or Pixels, width and height filled in from
 * the image, an aspect-ratio lock and a live "W × H → W × H" preview. The same
 * component draws the main panel and each chained Resize step.
 */
export function ResizeOptions({ values, onPatch, source, count = 1, idPrefix = 'opt', className }: ResizeOptionsProps): React.ReactElement {
  const settings = readResizeSettings(values);
  const size = useImageSize(source);
  const problem = resizeProblem(values);
  const errorId = `${idPrefix}-resize-error`;

  // Text being typed, so "" or "12." can sit in a field without being rewritten.
  const [draft, setDraft] = React.useState<{ width: string; height: string }>({
    width: shown(settings.width),
    height: shown(settings.height),
  });
  React.useEffect(() => {
    setDraft((d) => ({
      width: parseField(d.width) === settings.width ? d.width : shown(settings.width),
      height: parseField(d.height) === settings.height ? d.height : shown(settings.height),
    }));
  }, [settings.width, settings.height]);

  // Fill in the image's size: when the fields are empty, or still hold the previous image's size.
  const filled = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!size) return;
    const key = `${size.width}x${size.height}`;
    const untouched =
      (settings.width === 0 && settings.height === 0) ||
      (filled.current !== null && filled.current === `${settings.width}x${settings.height}`);
    if (untouched && filled.current !== key) onPatch({ width: size.width, height: size.height });
    filled.current = key;
    // Only when a new image arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  const aspect = size ? size.width / size.height : settings.width > 0 && settings.height > 0 ? settings.width / settings.height : 0;

  const setSide = (side: ResizeSide, raw: string): void => {
    setDraft((d) => ({ ...d, [side]: raw }));
    const value = parseField(raw);
    if (!settings.lockAspect) {
      onPatch({ [side]: value });
      return;
    }
    const other: ResizeSide = side === 'width' ? 'height' : 'width';
    const paired = pairedSide(side, value, aspect);
    onPatch({ [side]: value, anchor: side, ...(paired > 0 ? { [other]: paired } : {}) });
    if (paired > 0) setDraft((d) => ({ ...d, [side]: raw, [other]: String(paired) }));
  };

  const toggleLock = (): void => {
    if (settings.lockAspect) {
      onPatch({ lockAspect: false });
      return;
    }
    // Locking again: keep the width and bring the height back in proportion.
    const paired = settings.width > 0 ? pairedSide('width', settings.width, aspect) : 0;
    onPatch({ lockAspect: true, anchor: 'width', ...(paired > 0 ? { height: paired } : {}) });
  };

  const preview = (() => {
    if (problem || !size) return null;
    const line = describeResize(size.width, size.height, settings);
    if (count <= 1) return line;
    if (settings.mode === 'pixels' && settings.lockAspect) {
      const side = settings.anchor === 'height' ? `${settings.height} px high` : `${settings.width} px wide`;
      return `${line} for the first image. All ${count} images will be ${side}, each keeping its own shape.`;
    }
    if (settings.mode === 'pixels') return `${line}. All ${count} images will be exactly ${settings.width} × ${settings.height} px.`;
    return `${line} for the first image. All ${count} images are scaled by ${settings.percentage}%.`;
  })();

  const modes: { value: 'percentage' | 'pixels'; label: string }[] = [
    { value: 'percentage', label: 'Percentage (%)' },
    { value: 'pixels', label: 'Pixels (px)' },
  ];

  return (
    <div className={cn('space-y-4 rounded-card border border-border bg-card p-4', className)}>
      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
        <Sliders className="h-3.5 w-3.5 stroke-[1.75] text-primary" />
        <span>Options</span>
      </div>

      <fieldset>
        <legend className="mb-1.5 block text-xs font-medium text-muted-foreground">Resize by</legend>
        <div className="grid grid-cols-2 gap-1 rounded-btn border border-border bg-muted/40 p-1">
          {modes.map((m) => (
            <label
              key={m.value}
              className={cn(
                'cursor-pointer rounded-[calc(var(--radius-btn,6px)-2px)] px-2 py-1.5 text-center text-xs transition-colors focus-within:ring-2 focus-within:ring-ring',
                settings.mode === m.value ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <input
                type="radio"
                name={`${idPrefix}-resize-mode`}
                value={m.value}
                checked={settings.mode === m.value}
                onChange={() => onPatch({ mode: m.value })}
                className="sr-only"
              />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>

      {settings.mode === 'percentage' ? (
        <div className="space-y-1.5">
          <label htmlFor={`${idPrefix}-percentage`} className="block text-xs font-medium text-muted-foreground">
            Scale percentage
          </label>
          <div className="flex items-center gap-3">
            <input
              type="range"
              id={`${idPrefix}-percentage`}
              min={10}
              max={200}
              step={5}
              value={settings.percentage}
              onChange={(e) => onPatch({ percentage: Number(e.target.value) })}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary"
            />
            <span className="w-10 text-right font-mono text-xs text-muted-foreground">{settings.percentage}%</span>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-2">
          {(['width', 'height'] as const).map((side, i) => (
            <React.Fragment key={side}>
              {i === 1 && (
                <button
                  type="button"
                  aria-pressed={settings.lockAspect}
                  aria-label="Lock aspect ratio"
                  title={settings.lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                  onClick={toggleLock}
                  className={cn(
                    'mb-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    settings.lockAspect ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {settings.lockAspect ? <Link2 className="h-4 w-4" aria-hidden /> : <Link2Off className="h-4 w-4" aria-hidden />}
                </button>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <label htmlFor={`${idPrefix}-${side}`} className="block text-xs font-medium text-muted-foreground">
                  {side === 'width' ? 'Width (px)' : 'Height (px)'}
                </label>
                <input
                  id={`${idPrefix}-${side}`}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={16384}
                  step={1}
                  value={draft[side]}
                  placeholder={size ? String(size[side]) : ''}
                  onChange={(e) => setSide(side, e.target.value)}
                  aria-invalid={problem !== null && (!settings.lockAspect || settings.anchor === side) ? true : undefined}
                  aria-describedby={problem ? errorId : undefined}
                  className={cn(inputClass, problem && (!settings.lockAspect || settings.anchor === side) ? 'border-destructive' : 'border-border')}
                />
              </div>
            </React.Fragment>
          ))}
        </div>
      )}

      <div aria-live="polite" className="min-h-4 text-xs">
        {problem ? (
          <p id={errorId} className="text-destructive">
            {problem}
          </p>
        ) : preview ? (
          <p className="font-mono text-muted-foreground" data-testid="resize-preview">
            {preview}
          </p>
        ) : null}
      </div>
    </div>
  );
}
