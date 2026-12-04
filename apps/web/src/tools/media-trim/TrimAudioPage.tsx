import * as React from 'react';
import { FilePlus2, Loader2, Pause, Play, Scissors } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { ConvertResult } from '@/features/engines/types';
import { clampRange, formatTime, sameAudioFormat } from '@/features/engines/media/mediaMath';
import { Chip, inputClass, JobStatus, Panel, TimeField } from './shared';
import { useJob, useObjectUrl } from './hooks';
import { MIN_LENGTH, Timeline } from './Timeline';
import { Waveform } from './Waveform';
import { decodePeaks } from './decodePeaks';
import { useSelectionPlayer } from './useSelectionPlayer';

type Format = 'same' | 'mp3' | 'wav' | 'm4a';

export default function TrimAudioPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [peaks, setPeaks] = React.useState<Float32Array | null>(null);
  const [decoding, setDecoding] = React.useState(false);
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
  const [fadeIn, setFadeIn] = React.useState('0');
  const [fadeOut, setFadeOut] = React.useState('0');
  const [format, setFormat] = React.useState<Format>('same');
  const [notice, setNotice] = React.useState<string | null>(null);
  const [audio, setAudio] = React.useState<HTMLAudioElement | null>(null);
  const url = useObjectUrl(file);
  const job = useJob<ConvertResult>();
  const player = useSelectionPlayer(audio, range.start, range.end);
  const fadeInId = React.useId();
  const fadeOutId = React.useId();

  const open = (f: File): void => {
    job.reset();
    setFile(f);
    setPeaks(null);
    setDuration(0);
    durationSet.current = false;
    setNotice(null);
    setDecoding(true);
    decodePeaks(f)
      .then(({ peaks: p, duration: d }) => {
        setPeaks(p);
        initDuration(d);
      })
      .catch(() => setNotice('This browser could not draw the waveform for this file. You can still trim it by time.'))
      .finally(() => setDecoding(false));
  };

  const onMetadata = (): void => {
    initDuration(audio?.duration ?? 0);
  };

  const setSelection = (start: number, end: number): void => {
    setRange(clampRange(start, end, duration, MIN_LENGTH));
    job.reset();
  };

  const length = range.end - range.start;
  const fadeValue = (text: string): number => {
    const n = Number(text.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.min(n, length / 2) : 0;
  };
  const outFormat = file ? (format === 'same' ? sameAudioFormat(file.name) : format) : 'mp3';

  const run = (): void => {
    if (!file) return;
    player.pause();
    void job.start(async (ctx) => {
      const { trimAudio } = await import('@/features/engines/media/trim');
      return trimAudio(
        file,
        { start: range.start, end: range.end, fadeIn: fadeValue(fadeIn), fadeOut: fadeValue(fadeOut), format },
        ctx
      );
    });
  };

  const fadeField = (id: string, label: string, value: string, set: (v: string) => void): React.ReactElement => (
    <div className="min-w-0 flex-1 space-y-1.5">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="number"
          min={0}
          max={Math.floor(length / 2)}
          step={0.5}
          value={value}
          disabled={job.running}
          onChange={(e) => {
            set(e.target.value);
            job.reset();
          }}
          className={inputClass}
        />
        <span className="text-xs text-muted-foreground">s</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category="media" categoryLabel="Video & Audio" />

      {job.error && <ErrorBanner message={job.error} />}

      {!file || !url ? (
        <DropZone
          onFilesAdded={(files) => files[0] && open(files[0])}
          acceptedExtensions={tool.inputs.extensions}
          maxFileSizeMB={tool.limits.maxFileSizeMB}
          multiple={false}
          categoryName="an audio file"
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-label="Waveform and timeline" className="min-w-0 space-y-4 rounded-card border border-border bg-card p-3 sm:p-4">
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
                  setFile(null);
                }}
                disabled={job.running}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Choose another file
              </Button>
            </div>
            <audio ref={setAudio} src={url} preload="auto" onLoadedMetadata={onMetadata} className="hidden" />
            {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
            {decoding ? (
              <div className="flex h-16 items-center justify-center gap-2 rounded-btn bg-muted text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Reading the audio…
              </div>
            ) : (
              duration > 0 && (
                <>
                  <Timeline
                    duration={duration}
                    start={range.start}
                    end={range.end}
                    current={player.current}
                    onChange={setSelection}
                    onSeek={player.seek}
                    disabled={job.running}
                  >
                    {peaks && <Waveform peaks={peaks} duration={duration} start={range.start} end={range.end} />}
                  </Timeline>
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
                    <span className="ml-auto font-mono text-xs text-muted-foreground">{formatTime(player.current)}</span>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <TimeField label="Start time" value={range.start} onCommit={(t) => setSelection(t, range.end)} disabled={job.running} />
                    <TimeField label="End time" value={range.end} onCommit={(t) => setSelection(range.start, t)} disabled={job.running} />
                  </div>
                </>
              )
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Fade">
              <div className="flex gap-3">
                {fadeField(fadeInId, 'Fade in', fadeIn, setFadeIn)}
                {fadeField(fadeOutId, 'Fade out', fadeOut, setFadeOut)}
              </div>
            </Panel>

            <Panel title="Export">
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Output format">
                {(['same', 'mp3', 'wav', 'm4a'] as const).map((f) => (
                  <Chip
                    key={f}
                    selected={format === f}
                    onClick={() => {
                      setFormat(f);
                      job.reset();
                    }}
                    disabled={job.running}
                  >
                    {f === 'same' ? 'Same' : f.toUpperCase()}
                  </Chip>
                ))}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Selection</dt>
                <dd className="text-right font-mono text-foreground" data-testid="selection-length">
                  {formatTime(length)}
                </dd>
                <dt className="text-muted-foreground">Saves as</dt>
                <dd className="text-right font-mono text-foreground">{outFormat.toUpperCase()}</dd>
              </dl>
              {!job.running && (
                <Button className="h-10 w-full gap-2" onClick={run} disabled={duration <= 0}>
                  <Scissors className="h-4 w-4" />
                  Trim audio
                </Button>
              )}
              <JobStatus job={job} label="Trimming…" />
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
