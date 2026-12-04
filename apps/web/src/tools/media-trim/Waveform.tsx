import * as React from 'react';

const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/**
 * Waveform bars on a canvas: the selection in the theme's primary colour,
 * the rest muted. Decorative; the timeline sliders carry the meaning.
 */
export function Waveform({
  peaks,
  duration,
  start,
  end,
}: {
  peaks: Float32Array;
  duration: number;
  start: number;
  end: number;
}): React.ReactElement {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = React.useState(0);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const primary = cssVar('--primary', '#2563eb');
    const muted = cssVar('--muted-foreground', '#888888');
    const bar = 2;
    const gap = 1;
    const bars = Math.max(1, Math.floor(width / (bar + gap)));
    const mid = height / 2;
    for (let i = 0; i < bars; i++) {
      const from = Math.floor((i / bars) * peaks.length);
      const to = Math.max(from + 1, Math.floor(((i + 1) / bars) * peaks.length));
      let peak = 0;
      for (let j = from; j < to; j++) peak = Math.max(peak, peaks[j] ?? 0);
      const t = ((i + 0.5) / bars) * duration;
      g.fillStyle = t >= start && t <= end ? primary : muted;
      const h = Math.max(1, peak * (height - 8));
      g.fillRect(i * (bar + gap), mid - h / 2, bar, h);
    }
  }, [peaks, duration, start, end, width]);

  return <canvas ref={canvasRef} aria-hidden className="h-full w-full" />;
}
