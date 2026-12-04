import * as React from 'react';
import { cn } from '@/lib/utils';
import { applyRedactions } from './apply';
import {
  dragCorner,
  EFFECT_LABELS,
  keyboardStep,
  minSide,
  moveRect,
  rectFromPoints,
  resizeRect,
  type Corner,
  type Rect,
  type RedactArea,
} from './geometry';

interface Drag {
  pointerId: number;
  kind: 'draw' | 'move' | Corner;
  id: number | null;
  startX: number;
  startY: number;
  start: Rect;
}

export interface RedactStageProps {
  source: HTMLCanvasElement;
  areas: RedactArea[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onChange: (id: number, rect: Rect) => void;
  onDraw: (rect: Rect) => void;
  onRemove: (id: number) => void;
  /** Refs to each area's element, so the page can move focus to one. */
  areaRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
}

const MAX_STAGE_HEIGHT = 760;
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
const CORNER_POS: Record<Corner, string> = {
  nw: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
  ne: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
  sw: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
  se: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
};

export const HELP_ID = 'redact-area-help';

/** The photo with its redactions drawn live, and the areas on top to drag, resize and focus. */
export function RedactStage({
  source,
  areas,
  selectedId,
  onSelect,
  onChange,
  onDraw,
  onRemove,
  areaRefs,
}: RedactStageProps): React.ReactElement {
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const dragRef = React.useRef<Drag | null>(null);
  const [containerW, setContainerW] = React.useState(0);
  const [draft, setDraft] = React.useState<Rect | null>(null);

  React.useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setContainerW(Math.floor(entries[0]?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = source.width;
  const H = source.height;
  const maxH = Math.min(MAX_STAGE_HEIGHT, typeof window !== 'undefined' ? window.innerHeight * 0.65 : MAX_STAGE_HEIGHT);
  const scale = containerW > 0 ? Math.min(containerW / W, maxH / H, 1) : 0;
  const dw = Math.round(W * scale);
  const dh = Math.round(H * scale);

  // Redraw the preview: the photo, then each area's effect at preview size.
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || dw === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(dw * dpr);
    canvas.height = Math.round(dh * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    applyRedactions(canvas, areas, canvas.width / W, W, H);
  }, [source, areas, dw, dh, W, H]);

  const toSource = (e: React.PointerEvent): { x: number; y: number } => {
    const box = wrapRef.current?.querySelector('[data-stage]')?.getBoundingClientRect();
    return { x: ((e.clientX - (box?.left ?? 0)) / scale), y: ((e.clientY - (box?.top ?? 0)) / scale) };
  };

  const startDrag = (kind: Drag['kind'], area: RedactArea | null) => (e: React.PointerEvent): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = toSource(e);
    dragRef.current = {
      pointerId: e.pointerId,
      kind,
      id: area?.id ?? null,
      startX: p.x,
      startY: p.y,
      start: area ? { x: area.x, y: area.y, w: area.w, h: area.h } : { x: p.x, y: p.y, w: 0, h: 0 },
    };
    if (area) {
      onSelect(area.id);
      areaRefs.current.get(area.id)?.focus();
    } else {
      onSelect(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || scale === 0) return;
    const p = toSource(e);
    const dx = p.x - drag.startX;
    const dy = p.y - drag.startY;
    if (drag.kind === 'draw') {
      setDraft(rectFromPoints(drag.startX, drag.startY, p.x, p.y, W, H));
    } else if (drag.id !== null) {
      onChange(drag.id, drag.kind === 'move' ? moveRect(drag.start, dx, dy, W, H) : dragCorner(drag.kind, drag.start, dx, dy, W, H));
    }
  };

  const onPointerUp = (e: React.PointerEvent): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (drag.kind === 'draw' && draft) {
      const min = minSide(W, H);
      if (draft.w >= min && draft.h >= min) onDraw(draft);
    }
    setDraft(null);
  };

  const onAreaKey = (area: RedactArea) => (e: React.KeyboardEvent): void => {
    const step = keyboardStep(W, H);
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onRemove(area.id);
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onChange(area.id, e.shiftKey ? resizeRect(area, m[0], m[1], W, H) : moveRect(area, m[0], m[1], W, H));
  };

  const css = (r: Rect): React.CSSProperties => ({ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale });

  return (
    <div ref={wrapRef} className="w-full">
      <p id={HELP_ID} className="sr-only">
        Arrow keys move the area. Shift and arrow keys resize it. Delete removes it.
      </p>
      {scale > 0 && (
        <div
          data-stage
          className="relative mx-auto cursor-crosshair touch-none select-none rounded-[4px]"
          style={{ width: dw, height: dh }}
          onPointerDown={startDrag('draw', null)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <canvas ref={canvasRef} className="block h-full w-full" aria-hidden />
          {areas.map((area, i) => {
            const selected = area.id === selectedId;
            return (
              <div
                key={area.id}
                ref={(el) => {
                  if (el) areaRefs.current.set(area.id, el);
                  else areaRefs.current.delete(area.id);
                }}
                role="group"
                aria-roledescription="redaction area"
                aria-label={`Area ${i + 1}, ${EFFECT_LABELS[area.effect].toLowerCase()}, ${Math.round(area.w)} by ${Math.round(area.h)} pixels at ${Math.round(area.x)}, ${Math.round(area.y)}`}
                aria-describedby={HELP_ID}
                tabIndex={0}
                onFocus={() => onSelect(area.id)}
                onKeyDown={onAreaKey(area)}
                onPointerDown={startDrag('move', area)}
                className={cn(
                  'absolute cursor-move outline-none',
                  selected ? 'ring-2 ring-primary' : 'ring-1 ring-white/80',
                  'focus-visible:ring-2 focus-visible:ring-primary',
                )}
                style={{ ...css(area), boxShadow: '0 0 0 1px rgba(12,10,9,0.55)' }}
              >
                <span className="pointer-events-none absolute left-0 top-0 rounded-br-[4px] bg-black/70 px-1 font-mono text-[10px] leading-4 text-white">
                  {i + 1}
                </span>
                {selected &&
                  CORNERS.map((c) => (
                    <span
                      key={c}
                      aria-hidden
                      onPointerDown={startDrag(c, area)}
                      className={cn('absolute z-10 flex h-6 w-6 items-center justify-center', CORNER_POS[c])}
                    >
                      <span className="block h-3 w-3 rounded-[3px] border border-primary bg-white shadow-sm" />
                    </span>
                  ))}
              </div>
            );
          })}
          {draft && (
            <div className="pointer-events-none absolute border border-dashed border-white ring-1 ring-black/50" style={css(draft)} />
          )}
        </div>
      )}
    </div>
  );
}
