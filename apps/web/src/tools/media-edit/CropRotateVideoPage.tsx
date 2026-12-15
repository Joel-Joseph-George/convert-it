import * as React from 'react';
import { FilePlus2, FlipHorizontal2, FlipVertical2, Loader2, RotateCcw, RotateCw, Wand2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { MediaInfo } from '@/features/engines/media/common';
import type { ConvertResult } from '@/features/engines/types';
import { formatTime } from '@/features/engines/media/mediaMath';
import {
  ASPECTS,
  aspectCrop,
  clampCrop,
  fitRatio,
  isIdentity,
  normalizeRotation,
  outputSize,
  rotatedSize,
  type Crop,
  type Rotation,
  type TransformOptions,
} from '@/features/engines/media/transform';
import { Chip, JobStatus, Panel, inputClass } from '@/tools/media-trim/shared';
import { useJob, useObjectUrl } from '@/tools/media-trim/hooks';

const SIZES: { value: number | null; label: string }[] = [
  { value: null, label: 'Original' },
  { value: 1080, label: '1080p' },
  { value: 720, label: '720p' },
  { value: 480, label: '480p' },
];

/** Longest side of the preview canvas in pixels (the export uses full size). */
const PREVIEW_MAX = 960;

type Drag = { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'new'; x: number; y: number; crop: Crop };

export default function CropRotateVideoPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [info, setInfo] = React.useState<MediaInfo | null>(null);
  const [probing, setProbing] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [rotate, setRotate] = React.useState<Rotation>(0);
  const [flipH, setFlipH] = React.useState(false);
  const [flipV, setFlipV] = React.useState(false);
  const [aspect, setAspect] = React.useState('free');
  const [crop, setCrop] = React.useState<Crop | null>(null);
  const [maxShortSide, setMaxShortSide] = React.useState<number | null>(null);
  const [time, setTime] = React.useState(0);
  const url = useObjectUrl(file);
  const job = useJob<ConvertResult>();
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const drag = React.useRef<Drag | null>(null);
  const timeId = React.useId();

  const srcW = info?.width ?? 0;
  const srcH = info?.height ?? 0;
  const frame = rotatedSize(srcW, srcH, rotate);
  const ratio = ASPECTS.find((a) => a.id === aspect)?.ratio ?? null;
  const fullCrop: Crop = { left: 0, top: 0, width: frame.width, height: frame.height };
  const box = crop ?? fullCrop;
  const opts: TransformOptions = { rotate, flipH, flipV, crop, maxShortSide };
  const out = info ? outputSize(frame.width, frame.height, opts) : null;
  const unchanged = info ? isIdentity(opts, frame.width, frame.height) : true;

  const open = (f: File): void => {
    job.reset();
    setFile(f);
    setInfo(null);
    setCrop(null);
    setRotate(0);
    setFlipH(false);
    setFlipV(false);
    setAspect('free');
    setTime(0);
    setLoadError(null);
    setProbing(true);
    void import('@/features/engines/media/common')
      .then(({ probeMedia }) => probeMedia(f))
      .then((probed) => {
        if (!probed)
          setLoadError(`This browser cannot read "${f.name}". Convert it to MP4 with the Video Converter first.`);
        else if (!probed.hasVideo) setLoadError(`"${f.name}" has no video track.`);
        setInfo(probed?.hasVideo ? probed : null);
      })
      .catch(() => setLoadError(`Could not read "${f.name}".`))
      .finally(() => setProbing(false));
  };

  // Draw the current frame rotated and flipped, the way the export will look.
  const draw = React.useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !srcW || !srcH || video.readyState < 2) return;
    const scale = Math.min(1, PREVIEW_MAX / Math.max(frame.width, frame.height));
    canvas.width = Math.round(frame.width * scale);
    canvas.height = Math.round(frame.height * scale);
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.translate(canvas.width / 2, canvas.height / 2);
    g.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    g.rotate((rotate * Math.PI) / 180);
    g.drawImage(video, (-srcW * scale) / 2, (-srcH * scale) / 2, srcW * scale, srcH * scale);
  }, [frame.width, frame.height, srcW, srcH, rotate, flipH, flipV]);

  React.useEffect(draw, [draw]);

  const change = (fn: () => void): void => {
    fn();
    job.reset();
  };

  const turn = (by: number): void =>
    change(() => {
      const next = normalizeRotation(rotate + by);
      setRotate(next);
      const f = rotatedSize(srcW, srcH, next);
      setCrop(ratio ? aspectCrop(f.width, f.height, ratio) : null);
    });

  const chooseAspect = (id: string): void =>
    change(() => {
      setAspect(id);
      const r = ASPECTS.find((a) => a.id === id)?.ratio ?? null;
      setCrop(r ? aspectCrop(frame.width, frame.height, r) : null);
    });

  const setBox = (next: Crop): void => {
    const fitted = fitRatio(next, ratio, frame.width, frame.height);
    setCrop(
      fitted.left === 0 &&
        fitted.top === 0 &&
        fitted.width >= frame.width - 1 &&
        fitted.height >= frame.height - 1 &&
        !ratio
        ? null
        : fitted,
    );
    job.reset();
  };

  /** Pointer position in source-frame pixels. */
  const framePoint = (e: React.PointerEvent): { x: number; y: number } => {
    const rect = stageRef.current?.getBoundingClientRect() ?? new DOMRect(0, 0, 1, 1);
    return {
      x: ((e.clientX - rect.left) / rect.width) * frame.width,
      y: ((e.clientY - rect.top) / rect.height) * frame.height,
    };
  };

  const onPointerDown = (e: React.PointerEvent, mode: Drag['mode']): void => {
    if (job.running || !info) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = framePoint(e);
    drag.current = { mode, x: p.x, y: p.y, crop: mode === 'new' ? { left: p.x, top: p.y, width: 0, height: 0 } : box };
  };

  const onPointerMove = (e: React.PointerEvent): void => {
    const d = drag.current;
    if (!d) return;
    const p = framePoint(e);
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    const c = d.crop;
    if (d.mode === 'move') {
      setBox({
        ...c,
        left: Math.min(Math.max(0, c.left + dx), frame.width - c.width),
        top: Math.min(Math.max(0, c.top + dy), frame.height - c.height),
      });
      return;
    }
    // Resize from the corner opposite the anchor.
    const anchorX = d.mode === 'nw' || d.mode === 'sw' ? c.left + c.width : d.mode === 'new' ? d.x : c.left;
    const anchorY = d.mode === 'nw' || d.mode === 'ne' ? c.top + c.height : d.mode === 'new' ? d.y : c.top;
    const px = Math.min(Math.max(p.x, 0), frame.width);
    const py = Math.min(Math.max(p.y, 0), frame.height);
    const width = Math.abs(px - anchorX);
    const height = Math.abs(py - anchorY);
    if (width < 4 && height < 4) return;
    let w = width;
    let h = height;
    if (ratio) {
      if (w / Math.max(h, 1) > ratio) h = w / ratio;
      else w = h * ratio;
    }
    const left = px < anchorX ? anchorX - w : anchorX;
    const top = py < anchorY ? anchorY - h : anchorY;
    setBox({ left, top, width: w, height: h });
  };

  const onPointerUp = (): void => {
    drag.current = null;
  };

  /** Arrow keys move the crop box; Shift moves it further. */
  const onBoxKey = (e: React.KeyboardEvent): void => {
    const step = e.shiftKey ? 20 : 2;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    setBox(clampCrop({ ...box, left: box.left + m[0], top: box.top + m[1] }, frame.width, frame.height));
  };

  const run = (): void => {
    if (!file || !info) return;
    void job.start(async (ctx) => {
      const { transformVideo } = await import('@/features/engines/media/edit');
      return transformVideo(file, opts, { width: srcW, height: srcH }, ctx);
    });
  };

  const pct = (v: number, of: number): string => `${(v / Math.max(of, 1)) * 100}%`;
  const corners: Drag['mode'][] = ['nw', 'ne', 'sw', 'se'];

  return (
    <div className="space-y-6">
      <ToolPageHeader
        toolId={tool.id}
        title={tool.name}
        description={tool.description}
        category="media"
        categoryLabel="Video & Audio"
      />

      {(loadError || job.error) && <ErrorBanner message={(loadError ?? job.error) as string} />}

      {!file || !url ? (
        <DropZone
          onFilesAdded={(files) => files[0] && open(files[0])}
          acceptedExtensions={tool.inputs.extensions}
          maxFileSizeMB={tool.limits.maxFileSizeMB}
          multiple={false}
          categoryName="a video"
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <section
            aria-label="Video"
            className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium text-foreground" title={file.name}>
                {file.name}
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => {
                  job.reset();
                  setLoadError(null);
                  setFile(null);
                }}
                disabled={job.running}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Choose another video
              </Button>
            </div>

            {/* The element only feeds frames to the canvas preview. */}
            <video
              ref={videoRef}
              src={url}
              muted
              playsInline
              preload="auto"
              className="hidden"
              aria-hidden="true"
              onLoadedData={draw}
              onSeeked={draw}
            />

            <div className="relative flex items-center justify-center overflow-hidden rounded-btn bg-muted p-2">
              {info ? (
                <div
                  ref={stageRef}
                  className="relative max-h-[60vh] touch-none select-none"
                  style={{
                    aspectRatio: `${frame.width} / ${frame.height}`,
                    width: `min(100%, calc(60vh * ${frame.width / Math.max(frame.height, 1)}))`,
                  }}
                  onPointerDown={(e) => onPointerDown(e, 'new')}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  data-testid="crop-stage"
                >
                  <canvas
                    ref={canvasRef}
                    className="block h-full w-full"
                    aria-label="Preview of the edited video"
                    role="img"
                  />
                  <div
                    role="group"
                    tabIndex={0}
                    aria-label={`Crop area, ${box.width} by ${box.height} pixels at ${box.left}, ${box.top}. Arrow keys move it.`}
                    onKeyDown={onBoxKey}
                    onPointerDown={(e) => onPointerDown(e, 'move')}
                    className="absolute cursor-move outline-none ring-primary focus-visible:ring-2"
                    style={{
                      left: pct(box.left, frame.width),
                      top: pct(box.top, frame.height),
                      width: pct(box.width, frame.width),
                      height: pct(box.height, frame.height),
                      boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.45)',
                      border: '1px solid rgb(255 255 255 / 0.9)',
                    }}
                    data-testid="crop-box"
                  >
                    {corners.map((c) => (
                      <span
                        key={c}
                        aria-hidden="true"
                        onPointerDown={(e) => onPointerDown(e, c)}
                        className="absolute h-3 w-3 rounded-[2px] border border-white bg-primary"
                        style={{
                          left: c.endsWith('w') ? -6 : undefined,
                          right: c.endsWith('e') ? -6 : undefined,
                          top: c.startsWith('n') ? -6 : undefined,
                          bottom: c.startsWith('s') ? -6 : undefined,
                          cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize',
                        }}
                        data-testid={`crop-handle-${c}`}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex h-48 items-center justify-center">
                  {probing && <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Reading the video…" />}
                </div>
              )}
            </div>

            {info && (
              <>
                <div className="space-y-1.5">
                  <label htmlFor={timeId} className="flex justify-between text-xs text-muted-foreground">
                    <span>Preview frame</span>
                    <span className="font-mono">{formatTime(time)}</span>
                  </label>
                  <input
                    id={timeId}
                    type="range"
                    min={0}
                    max={Math.max(info.duration, 0.01)}
                    step={0.04}
                    value={time}
                    onChange={(e) => {
                      const t = Number(e.target.value);
                      setTime(t);
                      if (videoRef.current) videoRef.current.currentTime = t;
                    }}
                    className="w-full accent-[var(--primary)]"
                  />
                </div>
                <p className="font-mono text-[11px] text-muted-foreground" data-testid="source-info">
                  {srcW} × {srcH} · {formatTime(info.duration)}
                  {info.hasAudio ? '' : ' · no sound'}
                </p>
              </>
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Rotate & flip">
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => turn(-90)}
                  disabled={job.running || !info}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rotate left
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => turn(90)}
                  disabled={job.running || !info}
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate right
                </Button>
                <Chip
                  selected={flipH}
                  onClick={() => change(() => setFlipH((v) => !v))}
                  disabled={job.running || !info}
                >
                  <FlipHorizontal2 className="mr-1.5 h-3.5 w-3.5" />
                  Flip horizontal
                </Chip>
                <Chip
                  selected={flipV}
                  onClick={() => change(() => setFlipV((v) => !v))}
                  disabled={job.running || !info}
                >
                  <FlipVertical2 className="mr-1.5 h-3.5 w-3.5" />
                  Flip vertical
                </Chip>
              </div>
            </Panel>

            <Panel title="Crop">
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Aspect ratio">
                {ASPECTS.map((a) => (
                  <Chip
                    key={a.id}
                    selected={aspect === a.id}
                    onClick={() => chooseAspect(a.id)}
                    disabled={job.running || !info}
                  >
                    {a.label}
                  </Chip>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Drag on the preview to draw a crop, drag the box to move it, or set it exactly:
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {(['left', 'top', 'width', 'height'] as const).map((k) => (
                  <NumberBox
                    key={`${k}-${box[k]}`}
                    label={{ left: 'X', top: 'Y', width: 'Width', height: 'Height' }[k]}
                    value={box[k]}
                    disabled={job.running || !info}
                    onCommit={(v) => setBox({ ...box, [k]: v })}
                  />
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-full text-xs"
                onClick={() => chooseAspect('free')}
                disabled={job.running || !crop}
              >
                Reset crop
              </Button>
            </Panel>

            <Panel title="Size">
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Largest size">
                {SIZES.map((s) => (
                  <Chip
                    key={s.label}
                    selected={maxShortSide === s.value}
                    onClick={() => change(() => setMaxShortSide(s.value))}
                    disabled={job.running || !info}
                  >
                    {s.label}
                  </Chip>
                ))}
              </div>
            </Panel>

            <Panel title="Export">
              {out && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Output</dt>
                  <dd className="text-right font-mono text-foreground" data-testid="output-dims">
                    {out.width} × {out.height}
                  </dd>
                </dl>
              )}
              {unchanged && info && (
                <p className="text-[11px] text-muted-foreground">Rotate, flip, crop or resize the video first.</p>
              )}
              {!job.running && (
                <Button className="h-10 w-full gap-2" onClick={run} disabled={!info || unchanged}>
                  <Wand2 className="h-4 w-4" />
                  Export video
                </Button>
              )}
              <JobStatus job={job} label="Re-encoding…" />
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}

/** A small labelled number box that commits on Enter or blur. */
function NumberBox({
  label,
  value,
  onCommit,
  disabled,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  disabled?: boolean;
}): React.ReactElement {
  const id = React.useId();
  const [text, setText] = React.useState(String(value));
  const commit = (): void => {
    const n = Number(text);
    if (Number.isFinite(n) && n !== value) onCommit(n);
    else setText(String(value));
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[11px] text-muted-foreground">
        {label}
      </label>
      <input
        id={id}
        inputMode="numeric"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={`${inputClass} h-8 px-1.5 text-xs`}
      />
    </div>
  );
}
