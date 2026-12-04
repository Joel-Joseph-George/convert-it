import * as React from 'react';
import { cn } from '@/lib/utils';
import { formatTime, spokenTime } from '@/features/engines/media/mediaMath';

/** Arrow keys move a handle this much; with Shift, `BIG_STEP`. */
export const SMALL_STEP = 0.1;
export const BIG_STEP = 1;
/** Shortest selection, in seconds. */
export const MIN_LENGTH = 0.1;

/**
 * A timeline with start and end handles (keyboard sliders) and a playhead.
 * Clicking the track seeks; dragging a handle moves it. `children` is drawn
 * behind (the waveform on Trim Audio).
 */
export function Timeline({
  duration,
  start,
  end,
  current,
  onChange,
  onSeek,
  disabled,
  children,
  className,
}: {
  duration: number;
  start: number;
  end: number;
  current: number;
  onChange: (start: number, end: number) => void;
  onSeek: (time: number) => void;
  disabled?: boolean;
  children?: React.ReactNode;
  className?: string;
}): React.ReactElement {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = React.useState<'start' | 'end' | null>(null);
  const pct = (t: number): number => (duration > 0 ? (Math.min(Math.max(t, 0), duration) / duration) * 100 : 0);

  const timeAt = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1) * duration;
  };

  const move = React.useCallback(
    (which: 'start' | 'end', t: number) => {
      if (which === 'start') onChange(Math.min(Math.max(0, t), end - MIN_LENGTH), end);
      else onChange(start, Math.max(Math.min(duration, t), start + MIN_LENGTH));
    },
    [duration, end, onChange, start]
  );

  const onPointerMove = (e: React.PointerEvent): void => {
    if (dragging) move(dragging, timeAt(e.clientX));
  };

  const keyDown = (which: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const value = which === 'start' ? start : end;
    const step = e.shiftKey ? BIG_STEP : SMALL_STEP;
    let next: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + step;
    else if (e.key === 'PageDown') next = value - 10 * step;
    else if (e.key === 'PageUp') next = value + 10 * step;
    else if (e.key === 'Home') next = which === 'start' ? 0 : start + MIN_LENGTH;
    else if (e.key === 'End') next = which === 'start' ? end - MIN_LENGTH : duration;
    if (next === null) return;
    e.preventDefault();
    move(which, Math.round(next * 1000) / 1000);
    onSeek(Math.min(Math.max(next, 0), duration));
  };

  const handle = (which: 'start' | 'end'): React.ReactElement => {
    const value = which === 'start' ? start : end;
    const label = which === 'start' ? 'Start' : 'End';
    return (
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${label} of selection`}
        aria-valuemin={which === 'start' ? 0 : Math.round((start + MIN_LENGTH) * 100) / 100}
        aria-valuemax={which === 'start' ? Math.round((end - MIN_LENGTH) * 100) / 100 : Math.round(duration * 100) / 100}
        aria-valuenow={Math.round(value * 100) / 100}
        aria-valuetext={spokenTime(value)}
        aria-disabled={disabled || undefined}
        onKeyDown={disabled ? undefined : keyDown(which)}
        onPointerDown={(e) => {
          if (disabled) return;
          e.stopPropagation();
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          setDragging(which);
        }}
        className={cn(
          'absolute top-0 z-20 flex h-full w-4 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center rounded-[4px] bg-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
          disabled && 'cursor-default opacity-50'
        )}
        style={{ left: `${pct(value)}%` }}
      >
        <span aria-hidden className="h-5 w-0.5 rounded-full bg-primary-foreground/80" />
      </div>
    );
  };

  return (
    <div className={cn('space-y-1.5', className)}>
      <div
        ref={trackRef}
        className="relative h-16 select-none rounded-btn bg-muted"
        onPointerDown={(e) => {
          if (disabled) return;
          onSeek(timeAt(e.clientX));
        }}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
      >
        <div className="absolute inset-0 overflow-hidden rounded-btn">{children}</div>
        {/* Parts outside the selection are dimmed. */}
        <div aria-hidden className="absolute inset-y-0 left-0 rounded-l-btn bg-background/60" style={{ width: `${pct(start)}%` }} />
        <div aria-hidden className="absolute inset-y-0 right-0 rounded-r-btn bg-background/60" style={{ width: `${100 - pct(end)}%` }} />
        <div
          aria-hidden
          className="absolute inset-y-0 border-y-2 border-primary"
          style={{ left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` }}
        />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: `${pct(current)}%` }} />
        {handle('start')}
        {handle('end')}
      </div>
      <div aria-hidden className="flex justify-between font-mono text-[11px] text-muted-foreground">
        <span>0:00</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}
