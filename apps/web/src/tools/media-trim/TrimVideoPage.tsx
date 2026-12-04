import * as React from 'react';
import { FilePlus2, Loader2, Pause, Play, Scissors } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { ConvertResult } from '@/features/engines/types';
import type { MediaInfo } from '@/features/engines/media/common';
import { clampRange, formatTime, snapToKeyframe } from '@/features/engines/media/mediaMath';
import { Chip, JobStatus, Panel, TimeField } from './shared';
import { useJob, useObjectUrl } from './hooks';
import { MIN_LENGTH, Timeline } from './Timeline';
import { useSelectionPlayer } from './useSelectionPlayer';

export default function TrimVideoPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [info, setInfo] = React.useState<MediaInfo | null>(null);
  const [probing, setProbing] = React.useState(false);
  const [duration, setDuration] = React.useState(0);
  const [range, setRange] = React.useState({ start: 0, end: 0 });
  // The duration comes from whichever answers first (Mediabunny or the media element), once per file.
  const durationSet = React.useRef(false);
  const initDuration = (d: number): void => {
    if (durationSet.current || !Number.isFinite(d) || d <= 0) return;
    durationSet.current = true;
    setDuration(d);
    setRange({ start: 0, end: d });
  };
  const [exact, setExact] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const url = useObjectUrl(file);
  const [video, setVideoState] = React.useState<HTMLVideoElement | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const setVideo = React.useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    setVideoState(el);
  }, []);
  const job = useJob<ConvertResult>();
  const player = useSelectionPlayer(video, range.start, range.end);

  const open = (f: File): void => {
    job.reset();
    setFile(f);
    setInfo(null);
    setDuration(0);
    durationSet.current = false;
    setLoadError(null);
    setProbing(true);
    void import('@/features/engines/media/common')
      .then(({ probeMedia }) => probeMedia(f))
      .then((probed) => {
        setInfo(probed);
        // Mediabunny's duration is exact; the element's is the fallback for files it can't read.
        initDuration(probed?.duration || (videoRef.current?.duration ?? 0));
        if (probed && !probed.hasVideo) setLoadError(`"${f.name}" has no video track. Try Trim Audio instead.`);
      })
      .catch(() => setInfo(null))
      .finally(() => setProbing(false));
  };

  // Files Mediabunny can't read still get a duration from the video element (and ffmpeg.wasm does the cut).
  const onMetadata = (): void => {
    if (!probing) initDuration(video?.duration ?? 0);
  };

  const setSelection = (start: number, end: number): void => {
    setRange(clampRange(start, end, duration, MIN_LENGTH));
    job.reset();
  };

  const keyframes = info?.keyframes ?? [];
  const cutStart = exact ? range.start : snapToKeyframe(keyframes, range.start);
  const shifted = range.start - cutStart;
  const ready = Boolean(file && duration > 0 && !loadError);

  const run = (): void => {
    if (!file) return;
    player.pause();
    void job.start(async (ctx) => {
      const { trimVideo } = await import('@/features/engines/media/trim');
      return trimVideo(file, { start: range.start, end: range.end, exact }, ctx);
    });
  };

  return (
    <div className="space-y-6">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category="media" categoryLabel="Video & Audio" />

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
          <section aria-label="Video and timeline" className="min-w-0 space-y-4 rounded-card border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium text-foreground" title={file.name}>
                {file.name}
              </p>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => { job.reset(); setLoadError(null); setFile(null); }} disabled={job.running}>
                <FilePlus2 className="h-3.5 w-3.5" />
                Choose another video
              </Button>
            </div>
            <div className="relative overflow-hidden rounded-btn bg-muted">
              <video
                ref={setVideo}
                src={url}
                aria-label="Video preview"
                className="mx-auto max-h-[60vh] w-full"
                playsInline
                preload="auto"
                onLoadedMetadata={onMetadata}
                onError={() => !info && !probing && setLoadError('This browser cannot preview this video. You can still type the times below.')}
              />
              {probing && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  <span className="sr-only">Reading the video…</span>
                </div>
              )}
            </div>

            {duration > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" className="h-8 gap-1.5 text-xs" onClick={player.toggleSelection}>
                    {player.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {player.playing ? 'Pause' : 'Play selection'}
                  </Button>
                  <Button variant="secondary" size="sm" className="h-8 text-xs" onClick={() => setSelection(player.current, range.end)}>
                    Set start to current time
                  </Button>
                  <Button variant="secondary" size="sm" className="h-8 text-xs" onClick={() => setSelection(range.start, player.current)}>
                    Set end to current time
                  </Button>
                  <span className="ml-auto font-mono text-xs text-muted-foreground" aria-live="off">
                    {formatTime(player.current)}
                  </span>
                </div>
                <Timeline
                  duration={duration}
                  start={range.start}
                  end={range.end}
                  current={player.current}
                  onChange={setSelection}
                  onSeek={player.seek}
                  disabled={job.running}
                />
                <div className="flex flex-wrap gap-3">
                  <TimeField label="Start time" value={range.start} onCommit={(t) => setSelection(t, range.end)} disabled={job.running} />
                  <TimeField label="End time" value={range.end} onCommit={(t) => setSelection(range.start, t)} disabled={job.running} />
                </div>
              </>
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Cut">
              <div className="grid grid-cols-2 gap-1.5">
                <Chip selected={!exact} onClick={() => { setExact(false); job.reset(); }} disabled={job.running}>
                  Fast, no quality loss
                </Chip>
                <Chip selected={exact} onClick={() => { setExact(true); job.reset(); }} disabled={job.running}>
                  Exact cut
                </Chip>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {exact
                  ? 'Re-encodes the video so it starts on the exact frame. Slower, and the picture is compressed again.'
                  : 'Copies the video as it is, so it is quick and keeps the quality. The cut starts at the nearest keyframe at or before your start.'}
              </p>
            </Panel>

            <Panel title="Export">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Selection</dt>
                <dd className="text-right font-mono text-foreground" data-testid="selection-length">
                  {formatTime(range.end - range.start)}
                </dd>
                {!exact && ready && (
                  <>
                    <dt className="text-muted-foreground">Starts at</dt>
                    <dd className="text-right font-mono text-foreground">{formatTime(cutStart)}</dd>
                  </>
                )}
              </dl>
              {!exact && ready && shifted > 0.01 && (
                <p className="text-[11px] leading-relaxed text-warning">
                  The nearest keyframe is {shifted.toFixed(2)} s before your start, so the clip begins a little earlier. Choose
                  Exact cut to start on the frame.
                </p>
              )}
              {!job.running && (
                <Button className="h-10 w-full gap-2" onClick={run} disabled={!ready}>
                  <Scissors className="h-4 w-4" />
                  Trim video
                </Button>
              )}
              <JobStatus job={job} label={exact ? 'Re-encoding…' : 'Cutting…'} />
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
