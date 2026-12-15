import * as React from 'react';
import { ArrowDown, ArrowUp, Layers, Plus, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { ConvertResult } from '@/features/engines/types';
import { formatBytes, formatTime } from '@/features/engines/media/mediaMath';
import { mergedDuration } from '@/features/engines/media/joiner';
import { Chip, JobStatus, Panel } from '@/tools/media-trim/shared';
import { useJob, useObjectUrl } from '@/tools/media-trim/hooks';

type Format = 'mp3' | 'wav' | 'm4a' | 'ogg';
const FORMATS: { value: Format; label: string }[] = [
  { value: 'mp3', label: 'MP3' },
  { value: 'wav', label: 'WAV' },
  { value: 'm4a', label: 'M4A' },
  { value: 'ogg', label: 'OGG' },
];

interface Item {
  id: string;
  file: File;
  /** Seconds, once the browser has read it (null while reading, NaN if it can't). */
  duration: number | null;
}

let nextId = 0;

/** Read a file's duration with an <audio> element (cheap, no decoding). */
function readDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const done = (d: number): void => {
      URL.revokeObjectURL(url);
      audio.removeAttribute('src');
      resolve(d);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : NaN);
    audio.onerror = () => done(NaN);
    audio.src = url;
  });
}

export default function MergeAudioPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [items, setItems] = React.useState<Item[]>([]);
  const [crossfade, setCrossfade] = React.useState(0);
  const [format, setFormat] = React.useState<Format>('mp3');
  const job = useJob<ConvertResult>();
  const resultFile = React.useMemo(
    () => (job.result ? new File([job.result.blob], job.result.filename, { type: job.result.mime }) : null),
    [job.result],
  );
  const resultUrl = useObjectUrl(resultFile);
  const fadeId = React.useId();
  const addRef = React.useRef<HTMLInputElement | null>(null);
  const max = tool.limits.maxFiles ?? 50;

  const add = (files: File[]): void => {
    job.reset();
    const fresh = files
      .slice(0, Math.max(0, max - items.length))
      .map((file) => ({ id: `a${nextId++}`, file, duration: null }));
    setItems((prev) => [...prev, ...fresh]);
    for (const item of fresh) {
      void readDuration(item.file).then((d) =>
        setItems((prev) => prev.map((p) => (p.id === item.id ? { ...p, duration: d } : p))),
      );
    }
  };

  const move = (index: number, by: number): void => {
    job.reset();
    setItems((prev) => {
      const next = [...prev];
      const [it] = next.splice(index, 1);
      if (it) next.splice(index + by, 0, it);
      return next;
    });
  };

  const remove = (id: string): void => {
    job.reset();
    setItems((prev) => prev.filter((p) => p.id !== id));
  };

  const known = items.every((i) => i.duration !== null && Number.isFinite(i.duration));
  const total = known
    ? mergedDuration(
        items.map((i) => i.duration as number),
        crossfade,
      )
    : null;

  const run = (): void => {
    const files = items.map((i) => i.file);
    void job.start(async (ctx) => {
      const { mergeAudio } = await import('@/features/engines/media/merge');
      return mergeAudio(files, { crossfade, format }, ctx);
    });
  };

  return (
    <div className="space-y-6">
      <ToolPageHeader
        toolId={tool.id}
        title={tool.name}
        description={tool.description}
        category="media"
        categoryLabel="Video & Audio"
      />

      {job.error && <ErrorBanner message={job.error} />}

      {!items.length ? (
        <DropZone
          onFilesAdded={add}
          acceptedExtensions={tool.inputs.extensions}
          maxFileSizeMB={tool.limits.maxFileSizeMB}
          multiple
          categoryName="audio files"
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <section
            aria-label="Files in order"
            className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">
                {items.length} file{items.length === 1 ? '' : 's'}, joined top to bottom
              </h2>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => addRef.current?.click()}
                disabled={job.running || items.length >= max}
              >
                <Plus className="h-3.5 w-3.5" />
                Add files
              </Button>
              <input
                ref={addRef}
                type="file"
                multiple
                accept={tool.inputs.extensions.map((e) => `.${e}`).join(',')}
                className="sr-only"
                tabIndex={-1}
                aria-label="Add more audio files"
                onChange={(e) => {
                  add(Array.from(e.target.files ?? []));
                  e.target.value = '';
                }}
              />
            </div>
            <ol className="divide-y divide-border rounded-btn border border-border" data-testid="merge-list">
              {items.map((item, i) => (
                <li key={item.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="w-5 shrink-0 text-right font-mono text-xs text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground" title={item.file.name}>
                    {item.file.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {item.duration === null
                      ? '…'
                      : Number.isFinite(item.duration)
                        ? formatTime(item.duration, 1)
                        : formatBytes(item.file.size)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Move ${item.file.name} up`}
                    onClick={() => move(i, -1)}
                    disabled={job.running || i === 0}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Move ${item.file.name} down`}
                    onClick={() => move(i, 1)}
                    disabled={job.running || i === items.length - 1}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() => remove(item.id)}
                    disabled={job.running}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ol>
            {resultUrl && (
              <audio src={resultUrl} controls className="w-full" aria-label="Merged audio preview">
                <track kind="captions" />
              </audio>
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Crossfade">
              <label htmlFor={fadeId} className="flex justify-between text-xs text-muted-foreground">
                <span>Overlap between files</span>
                <span className="font-mono text-foreground">{crossfade === 0 ? 'None' : `${crossfade} s`}</span>
              </label>
              <input
                id={fadeId}
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={crossfade}
                disabled={job.running}
                onChange={(e) => {
                  setCrossfade(Number(e.target.value));
                  job.reset();
                }}
                className="w-full accent-[var(--primary)]"
              />
            </Panel>

            <Panel title="Export">
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Output format">
                {FORMATS.map((f) => (
                  <Chip
                    key={f.value}
                    selected={format === f.value}
                    onClick={() => {
                      setFormat(f.value);
                      job.reset();
                    }}
                    disabled={job.running}
                  >
                    {f.label}
                  </Chip>
                ))}
              </div>
              {total !== null && items.length > 1 && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Length</dt>
                  <dd className="text-right font-mono text-foreground" data-testid="merged-length">
                    {formatTime(total, 1)}
                  </dd>
                </dl>
              )}
              {items.length < 2 && <p className="text-[11px] text-muted-foreground">Add at least two files.</p>}
              {!job.running && (
                <Button className="h-10 w-full gap-2" onClick={run} disabled={items.length < 2}>
                  <Layers className="h-4 w-4" />
                  Merge audio
                </Button>
              )}
              <JobStatus job={job} label="Merging…" />
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
