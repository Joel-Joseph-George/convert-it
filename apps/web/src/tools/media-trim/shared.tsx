import * as React from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ConvertResult } from '@/features/engines/types';
import { downloadBlob, type Job } from './hooks';
import { formatBytes, formatTime, parseTime } from '@/features/engines/media/mediaMath';

/** A titled card in the side column, like the image editor's panels. */
export function Panel({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4">
      <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** Small toggle chip (aria-pressed), as in the image editor. */
export function Chip({
  selected,
  onClick,
  children,
  disabled,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        // No colour transition: a chip mid-fade can fail contrast checks.
        'inline-flex h-8 items-center justify-center rounded-chip px-2 text-xs font-medium disabled:opacity-50',
        selected
          ? 'bg-primary text-primary-foreground'
          : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      {children}
    </button>
  );
}

export const inputClass =
  'h-9 w-full rounded-btn border border-input bg-card px-2.5 font-mono text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * A labelled time box ("1:05.25"). It commits on Enter or when it loses
 * focus; text that isn't a time is put back to the current value.
 */
export function TimeField({
  label,
  value,
  onCommit,
  disabled,
}: {
  label: string;
  value: number;
  onCommit: (seconds: number) => void;
  disabled?: boolean;
}): React.ReactElement {
  const id = React.useId();
  const [text, setText] = React.useState(formatTime(value));
  const [invalid, setInvalid] = React.useState(false);
  // Bumped after each commit so the box shows the value the page settled on (it may clamp it).
  const [synced, setSynced] = React.useState(0);
  const dirty = React.useRef(false);
  React.useEffect(() => {
    setText(formatTime(value));
    setInvalid(false);
  }, [value, synced]);
  const commit = (): void => {
    if (!dirty.current) return;
    const parsed = parseTime(text);
    if (parsed === null) {
      setInvalid(true);
      return;
    }
    dirty.current = false;
    onCommit(parsed);
    setSynced((n) => n + 1);
  };
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      <input
        id={id}
        inputMode="decimal"
        value={text}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-err` : undefined}
        onChange={(e) => {
          dirty.current = true;
          setText(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className={cn(inputClass, invalid && 'border-destructive')}
      />
      {invalid && (
        <p id={`${id}-err`} className="text-[11px] text-destructive">
          Use seconds or m:ss, e.g. 1:05.5
        </p>
      )}
    </div>
  );
}

/** Progress bar with cancel while running; size and download when done. */
export function JobStatus<R extends ConvertResult>({
  job,
  label,
  extra,
}: {
  job: Job<R>;
  label: string;
  extra?: React.ReactNode;
}): React.ReactElement | null {
  if (job.running) {
    return (
      <div className="space-y-2" aria-live="polite">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            {label}
          </span>
          <span className="font-mono">{job.progress}%</span>
        </div>
        <div
          role="progressbar"
          aria-label={label}
          aria-valuenow={job.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1 w-full overflow-hidden rounded-full bg-border"
        >
          <div className="h-full rounded-full bg-primary transition-[width] duration-200 ease-linear" style={{ width: `${job.progress}%` }} />
        </div>
        <Button variant="secondary" size="sm" className="h-8 w-full gap-1.5 text-xs" onClick={job.cancel}>
          <X className="h-3.5 w-3.5" />
          Cancel
        </Button>
      </div>
    );
  }
  if (job.result) {
    const res = job.result;
    return (
      <div className="space-y-2 rounded-btn border border-border bg-muted/40 p-3" aria-live="polite">
        <p className="truncate text-xs text-foreground" title={res.filename}>
          {res.filename}
        </p>
        <p className="font-mono text-xs text-success" data-testid="result-size">
          {formatBytes(res.sizeBytes)}
        </p>
        {extra}
        <Button size="sm" className="h-8 w-full gap-1.5 text-xs" onClick={() => downloadBlob(res.blob, res.filename)}>
          <Download className="h-3.5 w-3.5" />
          Download
        </Button>
      </div>
    );
  }
  return null;
}
