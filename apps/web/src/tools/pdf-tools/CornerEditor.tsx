import * as React from 'react';
import type { Point, Quad } from '@/features/engines/pdf/scan';

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const STEP = 0.005;
const BIG_STEP = 0.03;

function clamp(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * A photo with the page outline on top and a handle at each corner, to drag
 * (mouse, pen or finger) or move with the arrow keys.
 */
export function CornerEditor({
  url,
  width,
  height,
  quad,
  onChange,
  describe,
}: {
  url: string;
  width: number;
  height: number;
  quad: Quad;
  onChange: (quad: Quad) => void;
  /** Help text read with each handle (says how to move it on this device). */
  describe: string;
}): React.ReactElement {
  const box = React.useRef<HTMLDivElement | null>(null);
  const dragging = React.useRef<{ pointerId: number; corner: number } | null>(null);
  const helpId = React.useId();
  const maskId = `corner-mask-${helpId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const set = (corner: number, p: Point): void => {
    const next = quad.map((q, i) => (i === corner ? { x: clamp(p.x), y: clamp(p.y) } : q)) as Quad;
    onChange(next);
  };

  const pointAt = (e: React.PointerEvent): Point => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const points = quad.map((p) => `${p.x * width},${p.y * height}`).join(' ');

  return (
    <div
      ref={box}
      className="relative mx-auto touch-none select-none"
      style={{ aspectRatio: `${width} / ${height}`, maxWidth: `min(100%, calc(65vh * ${width / height}))` }}
      onPointerMove={(e) => {
        const d = dragging.current;
        if (d && d.pointerId === e.pointerId) set(d.corner, pointAt(e));
      }}
      onPointerUp={() => {
        dragging.current = null;
      }}
      onPointerCancel={() => {
        dragging.current = null;
      }}
    >
      <img src={url} alt="The photo" draggable={false} className="block h-full w-full" />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width={width} height={height} fill="white" />
            <polygon points={points} fill="black" />
          </mask>
        </defs>
        <rect width={width} height={height} fill="rgba(0,0,0,0.45)" mask={`url(#${maskId})`} />
        <polygon points={points} fill="none" stroke="#3b82f6" strokeWidth={Math.max(width, height) / 300} />
      </svg>
      <p id={helpId} className="sr-only">
        {describe}
      </p>
      {quad.map((p, i) => (
        <button
          key={i}
          type="button"
          aria-label={`${NAMES[i]} corner, at ${Math.round(p.x * 100)}% across and ${Math.round(p.y * 100)}% down`}
          aria-describedby={helpId}
          className="absolute h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragging.current = { pointerId: e.pointerId, corner: i };
          }}
          onPointerMove={(e) => {
            const d = dragging.current;
            if (d && d.pointerId === e.pointerId) set(i, pointAt(e));
          }}
          onPointerUp={() => {
            dragging.current = null;
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? BIG_STEP : STEP;
            const moves: Record<string, [number, number]> = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
            };
            const m = moves[e.key];
            if (!m) return;
            e.preventDefault();
            set(i, { x: p.x + m[0], y: p.y + m[1] });
          }}
        >
          <span className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-500 shadow" />
        </button>
      ))}
    </div>
  );
}
