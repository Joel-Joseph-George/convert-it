import * as React from 'react';
import { Camera, FilePlus2, Images, LayoutGrid, Loader2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { MediaInfo } from '@/features/engines/media/common';
import type { ConvertResult } from '@/features/engines/types';
import { formatTime } from '@/features/engines/media/mediaMath';
import { Chip, JobStatus, Panel, inputClass } from '@/tools/media-trim/shared';
import { useJob, useObjectUrl } from '@/tools/media-trim/hooks';

type Mode = 'current' | 'interval' | 'sheet';
type Format = 'png' | 'jpg';

const MAX_FRAMES = 600;

export default function FrameExtractorPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [info, setInfo] = React.useState<MediaInfo | null>(null);
  const [duration, setDuration] = React.useState(0);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [preparing, setPreparing] = React.useState(false);
  const [mode, setMode] = React.useState<Mode>('current');
  const [format, setFormat] = React.useState<Format>('png');
  const [everyText, setEveryText] = React.useState('5');
  const [cols, setCols] = React.useState(4);
  const [rows, setRows] = React.useState(4);
  const [current, setCurrent] = React.useState(0);
  const url = useObjectUrl(file);
  const job = useJob<ConvertResult>();
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const everyId = React.useId();
  const colsId = React.useId();
  const rowsId = React.useId();
  const isImage = job.result?.mime.startsWith('image/') ?? false;
  const previewUrl = useObjectUrl(
    React.useMemo(
      () => (job.result && isImage ? new File([job.result.blob], job.result.filename) : null),
      [job.result, isImage],
    ),
  );

  // Each open() gets a number; a GIF or probe that finishes after a newer file was opened is ignored.
  const opening = React.useRef(0);
  const gifAbort = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => gifAbort.current?.abort(), []);

  const open = (f: File, fromGif = false): void => {
    const id = fromGif ? opening.current : ++opening.current;
    if (!fromGif) {
      gifAbort.current?.abort();
      gifAbort.current = null;
    }
    if (/\.gif$/i.test(f.name) || f.type === 'image/gif') {
      // No browser video decoder reads GIFs: make a short video of it first.
      job.reset();
      setFile(null);
      setLoadError(null);
      setPreparing(true);
      const abort = new AbortController();
      gifAbort.current = abort;
      void import('@/features/engines/media/gifToVideo')
        .then(({ gifToVideo }) => gifToVideo(f, abort.signal))
        .then((video) => {
          if (opening.current === id) open(video, true);
        })
        .catch((err: unknown) => {
          if (opening.current === id) setLoadError(err instanceof Error ? err.message : `Could not open "${f.name}".`);
        })
        .finally(() => {
          if (opening.current === id) setPreparing(false);
        });
      return;
    }
    job.reset();
    setFile(f);
    setInfo(null);
    setDuration(0);
    setCurrent(0);
    setLoadError(null);
    void import('@/features/engines/media/common')
      .then(({ probeMedia }) => probeMedia(f))
      .then((probed) => {
        if (opening.current !== id) return;
        if (probed && !probed.hasVideo) setLoadError(`"${f.name}" has no video track.`);
        setInfo(probed);
        if (probed?.duration) setDuration(probed.duration);
      })
      .catch(() => {
        if (opening.current === id) setInfo(null);
      });
  };

  const every = Number(everyText.replace(',', '.'));
  const validEvery = Number.isFinite(every) && every >= 0.1;
  const intervalCount = validEvery && duration ? Math.min(MAX_FRAMES, Math.ceil(duration / every - 1e-6)) : 0;
  const tooMany = validEvery && duration ? duration / every > MAX_FRAMES : false;
  const videoW = info?.width || videoRef.current?.videoWidth || 0;
  const videoH = info?.height || videoRef.current?.videoHeight || 0;
  const ready = Boolean(file && duration > 0 && (mode !== 'interval' || (validEvery && !tooMany)));

  const change =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      job.reset();
    };

  const run = (): void => {
    if (!file) return;
    const at = videoRef.current?.currentTime ?? current;
    void job.start(async (ctx) => {
      const frames = await import('@/features/engines/media/frames');
      if (mode === 'sheet')
        return frames.contactSheet(
          file,
          { cols, rows, duration, videoW: videoW || 16, videoH: videoH || 9, format },
          ctx,
        );
      const times = mode === 'current' ? [at] : frames.intervalTimes(duration, every);
      return frames.extractFrames(file, times, format, ctx);
    });
  };

  const label =
    mode === 'current'
      ? 'Save this frame'
      : mode === 'interval'
        ? intervalCount
          ? `Save ${intervalCount} frames`
          : 'Save frames'
        : 'Make contact sheet';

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

      {preparing && (
        <p role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening the GIF…
        </p>
      )}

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
            <div className="relative overflow-hidden rounded-btn bg-muted">
              <video
                ref={videoRef}
                src={url}
                controls
                aria-label="Video preview"
                className="mx-auto max-h-[60vh] w-full"
                playsInline
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (!duration && Number.isFinite(d)) setDuration(d);
                }}
                onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
                onSeeked={(e) => setCurrent(e.currentTarget.currentTime)}
              />
            </div>
            <p className="font-mono text-[11px] text-muted-foreground">
              {videoW ? `${videoW} × ${videoH} · ` : ''}
              {formatTime(duration)} · current frame <span data-testid="current-time">{formatTime(current)}</span>
            </p>
            {previewUrl && (
              <img
                src={previewUrl}
                alt="The saved image"
                className="mx-auto max-h-[50vh] rounded-btn border border-border"
                data-testid="result-preview"
              />
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Frames">
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="What to save">
                <Chip selected={mode === 'current'} onClick={() => change(setMode)('current')} disabled={job.running}>
                  This frame
                </Chip>
                <Chip selected={mode === 'interval'} onClick={() => change(setMode)('interval')} disabled={job.running}>
                  Every N s
                </Chip>
                <Chip selected={mode === 'sheet'} onClick={() => change(setMode)('sheet')} disabled={job.running}>
                  Contact sheet
                </Chip>
              </div>
              {mode === 'current' && (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Pause the video on the frame you want, or step with the arrow keys in the player.
                </p>
              )}
              {mode === 'interval' && (
                <div className="space-y-1.5">
                  <label htmlFor={everyId} className="block text-xs text-muted-foreground">
                    One frame every (seconds)
                  </label>
                  <input
                    id={everyId}
                    type="number"
                    min={0.1}
                    step="any"
                    value={everyText}
                    disabled={job.running}
                    onChange={(e) => change(setEveryText)(e.target.value)}
                    className={inputClass}
                  />
                  {tooMany ? (
                    <p className="text-[11px] text-destructive">
                      That is more than {MAX_FRAMES} frames. Choose a longer interval.
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">{intervalCount} images in a ZIP.</p>
                  )}
                </div>
              )}
              {mode === 'sheet' && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label htmlFor={colsId} className="block text-xs text-muted-foreground">
                      Columns
                    </label>
                    <input
                      id={colsId}
                      type="number"
                      min={1}
                      max={10}
                      value={cols}
                      disabled={job.running}
                      onChange={(e) => change(setCols)(clampInt(e.target.value, 1, 10))}
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor={rowsId} className="block text-xs text-muted-foreground">
                      Rows
                    </label>
                    <input
                      id={rowsId}
                      type="number"
                      min={1}
                      max={10}
                      value={rows}
                      disabled={job.running}
                      onChange={(e) => change(setRows)(clampInt(e.target.value, 1, 10))}
                      className={inputClass}
                    />
                  </div>
                  <p className="col-span-2 text-[11px] text-muted-foreground">
                    {cols * rows} frames spread over the video, with their times, in one image.
                  </p>
                </div>
              )}
            </Panel>

            <Panel title="Export">
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Image format">
                <Chip selected={format === 'png'} onClick={() => change(setFormat)('png')} disabled={job.running}>
                  PNG
                </Chip>
                <Chip selected={format === 'jpg'} onClick={() => change(setFormat)('jpg')} disabled={job.running}>
                  JPG
                </Chip>
              </div>
              {!job.running && (
                <Button className="h-10 w-full gap-2" onClick={run} disabled={!ready}>
                  {mode === 'current' ? (
                    <Camera className="h-4 w-4" />
                  ) : mode === 'interval' ? (
                    <Images className="h-4 w-4" />
                  ) : (
                    <LayoutGrid className="h-4 w-4" />
                  )}
                  {label}
                </Button>
              )}
              {!duration && !loadError && (
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> Reading the video…
                </p>
              )}
              <JobStatus job={job} label="Reading frames…" />
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}

function clampInt(text: string, min: number, max: number): number {
  const n = Math.round(Number(text));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}
