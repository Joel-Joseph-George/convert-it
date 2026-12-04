import * as React from 'react';
import { FilePlus2, Loader2, Shrink } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { MediaInfo } from '@/features/engines/media/common';
import type { CompressOptions, CompressPlan } from '@/features/engines/media/compress';
import type { ConvertResult } from '@/features/engines/types';
import { formatBytes, formatTime, type QualityPreset } from '@/features/engines/media/mediaMath';
import { Chip, inputClass, JobStatus, Panel } from './shared';
import { useJob, useObjectUrl } from './hooks';

const SIZE_PRESETS = [8, 10, 25, 50];
const RESOLUTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'Original' },
  { value: 1080, label: '1080p' },
  { value: 720, label: '720p' },
  { value: 480, label: '480p' },
];
const QUALITIES: { value: QualityPreset; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'small', label: 'Small' },
];

type Planner = (info: MediaInfo, opts: CompressOptions) => CompressPlan;

export default function CompressVideoPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [info, setInfo] = React.useState<MediaInfo | null>(null);
  const [probing, setProbing] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<'size' | 'quality'>('size');
  const [targetText, setTargetText] = React.useState('25');
  const [preset, setPreset] = React.useState<QualityPreset>('medium');
  const [maxResolution, setMaxResolution] = React.useState<number | null>(null);
  const [dropAudio, setDropAudio] = React.useState(false);
  const [planner, setPlanner] = React.useState<Planner | null>(null);
  const url = useObjectUrl(file);
  const job = useJob<ConvertResult>();
  const targetId = React.useId();
  const audioId = React.useId();

  React.useEffect(() => {
    void import('@/features/engines/media/compress').then((m) => setPlanner(() => m.planCompression));
  }, []);

  const open = (f: File): void => {
    job.reset();
    setFile(f);
    setInfo(null);
    setLoadError(null);
    setProbing(true);
    void import('@/features/engines/media/common')
      .then(({ probeMedia }) => probeMedia(f))
      .then((probed) => {
        if (!probed) setLoadError(`This browser cannot read "${f.name}". Convert it to MP4 with the Video Converter first.`);
        else if (!probed.hasVideo) setLoadError(`"${f.name}" has no video track.`);
        setInfo(probed);
      })
      .catch(() => setLoadError(`Could not read "${f.name}".`))
      .finally(() => setProbing(false));
  };

  const targetMB = Number(targetText.replace(',', '.'));
  const validTarget = Number.isFinite(targetMB) && targetMB > 0;
  const opts: CompressOptions = { mode, targetMB: validTarget ? targetMB : 25, preset, maxResolution, dropAudio };
  const plan = info && planner && info.hasVideo ? planner(info, opts) : null;
  const ready = Boolean(file && info?.hasVideo && (mode === 'quality' || validTarget));
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    job.reset();
  };

  const run = (): void => {
    if (!file || !info) return;
    void job.start(async (ctx) => {
      const { compressVideo } = await import('@/features/engines/media/compress');
      return compressVideo(file, opts, ctx, info);
    });
  };

  const saved = job.result && file ? Math.round((1 - job.result.sizeBytes / file.size) * 100) : 0;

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
          <section aria-label="Video" className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4">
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
              <video src={url} controls aria-label="Video preview" className="mx-auto max-h-[60vh] w-full" playsInline preload="metadata" />
              {probing && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  <span className="sr-only">Reading the video…</span>
                </div>
              )}
            </div>
            {info && (
              <p className="font-mono text-[11px] text-muted-foreground" data-testid="source-info">
                {info.width} × {info.height} · {formatTime(info.duration)} · {formatBytes(file.size)}
                {info.hasAudio ? '' : ' · no sound'}
              </p>
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Compress">
              <div className="grid grid-cols-2 gap-1.5">
                <Chip selected={mode === 'size'} onClick={() => change(setMode)('size')} disabled={job.running}>
                  Target size
                </Chip>
                <Chip selected={mode === 'quality'} onClick={() => change(setMode)('quality')} disabled={job.running}>
                  Quality
                </Chip>
              </div>
              {mode === 'size' ? (
                <div className="space-y-2">
                  <label htmlFor={targetId} className="block text-xs text-muted-foreground">
                    Keep it under
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id={targetId}
                      type="number"
                      min={0.01}
                      step="any"
                      value={targetText}
                      disabled={job.running}
                      onChange={(e) => change(setTargetText)(e.target.value)}
                      className={inputClass}
                    />
                    <span className="text-xs text-muted-foreground">MB</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SIZE_PRESETS.map((mb) => (
                      <Chip key={mb} selected={targetMB === mb} onClick={() => change(setTargetText)(String(mb))} disabled={job.running}>
                        {mb} MB
                      </Chip>
                    ))}
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">8–10 MB suits Discord and most email, 25 MB Gmail attachments.</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Quality">
                  {QUALITIES.map((q) => (
                    <Chip key={q.value} selected={preset === q.value} onClick={() => change(setPreset)(q.value)} disabled={job.running}>
                      {q.label}
                    </Chip>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Resolution">
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Largest resolution">
                {RESOLUTIONS.map((r) => (
                  <Chip key={r.label} selected={maxResolution === r.value} onClick={() => change(setMaxResolution)(r.value)} disabled={job.running}>
                    {r.label}
                  </Chip>
                ))}
              </div>
              <label htmlFor={audioId} className="flex items-center gap-2 text-xs text-foreground">
                <input
                  id={audioId}
                  type="checkbox"
                  checked={dropAudio}
                  disabled={job.running}
                  onChange={(e) => change(setDropAudio)(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                Remove the sound
              </label>
            </Panel>

            <Panel title="Export">
              {plan && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Output</dt>
                  <dd className="text-right font-mono text-foreground" data-testid="output-size">
                    {plan.width} × {plan.height}
                  </dd>
                  <dt className="text-muted-foreground">Estimated size</dt>
                  <dd className="text-right font-mono text-foreground" data-testid="estimate">
                    ~{formatBytes(plan.estimatedBytes)}
                  </dd>
                </dl>
              )}
              {plan?.warning && mode === 'size' && <p className="text-[11px] leading-relaxed text-warning">{plan.warning}</p>}
              {mode === 'size' && !validTarget && <p className="text-[11px] text-destructive">Enter a size in MB.</p>}
              {!job.running && (
                <Button className="h-10 w-full gap-2" onClick={run} disabled={!ready}>
                  <Shrink className="h-4 w-4" />
                  Compress video
                </Button>
              )}
              <JobStatus
                job={job}
                label="Compressing…"
                extra={
                  job.result && (
                    <p className="text-[11px] text-muted-foreground">
                      {saved > 0 ? `${saved}% smaller than the original.` : 'Not smaller than the original: try a lower size or resolution.'}
                    </p>
                  )
                }
              />
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
