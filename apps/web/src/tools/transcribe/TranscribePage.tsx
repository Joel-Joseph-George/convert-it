import * as React from 'react';
import { Copy, Download, FilePlus2, Loader2, Mic, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { formatBytes, formatTime } from '@/features/engines/media/mediaMath';
import { captionFilename, CAPTION_MIME, formatCues, type CaptionFormat, type Cue } from '@/features/captions/format';
import { useFinePointer } from '@/lib/device';
import { copyText } from '@/lib/clipboard';
import { Panel, inputClass } from '@/tools/media-trim/shared';
import { downloadBlob } from '@/tools/media-trim/hooks';
import type { Reply, Work } from './whisper.worker';

const LANGUAGES: { value: string; label: string }[] = [
  { value: '', label: 'Detect automatically' },
  ...[
    ['english', 'English'],
    ['spanish', 'Spanish'],
    ['french', 'French'],
    ['german', 'German'],
    ['italian', 'Italian'],
    ['portuguese', 'Portuguese'],
    ['dutch', 'Dutch'],
    ['russian', 'Russian'],
    ['ukrainian', 'Ukrainian'],
    ['polish', 'Polish'],
    ['turkish', 'Turkish'],
    ['arabic', 'Arabic'],
    ['hindi', 'Hindi'],
    ['tamil', 'Tamil'],
    ['malayalam', 'Malayalam'],
    ['chinese', 'Chinese'],
    ['japanese', 'Japanese'],
    ['korean', 'Korean'],
    ['indonesian', 'Indonesian'],
    ['vietnamese', 'Vietnamese'],
  ].map(([value = '', label = '']) => ({ value, label })),
];

const MODEL_MB = 41;
/** Longer than this on a phone or tablet gets a memory warning. */
const LONG_ON_TOUCH_SEC = 20 * 60;

type Status = { kind: 'idle' } | { kind: 'running'; message: string; fraction: number } | { kind: 'done' };

export default function TranscribePage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [duration, setDuration] = React.useState(0);
  const [language, setLanguage] = React.useState('');
  const [translate, setTranslate] = React.useState(false);
  const [cues, setCues] = React.useState<Cue[]>([]);
  const [status, setStatus] = React.useState<Status>({ kind: 'idle' });
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const worker = React.useRef<Worker | null>(null);
  const abort = React.useRef<AbortController | null>(null);
  const finePointer = useFinePointer();
  const langId = React.useId();
  const translateId = React.useId();

  const stopWorker = React.useCallback(() => {
    // Abort first: it settles the pending ask() so the decode loop can close its input.
    abort.current?.abort();
    abort.current = null;
    worker.current?.terminate();
    worker.current = null;
  }, []);
  React.useEffect(() => stopWorker, [stopWorker]);

  const open = (f: File): void => {
    stopWorker();
    setFile(f);
    setCues([]);
    setError(null);
    setStatus({ kind: 'idle' });
    setDuration(0);
    void import('@/features/engines/media/common')
      .then(({ probeMedia }) => probeMedia(f))
      .then((info) => setDuration(info?.duration ?? 0))
      .catch(() => {});
  };

  /**
   * Send one message and wait for the reply that ends it (ready, segments or error).
   * A terminated worker never replies, so cancelling rejects through `signal`.
   */
  const ask = (
    w: Worker,
    work: Work,
    onProgress: (message: string, fraction?: number) => void,
    signal: AbortSignal,
  ): Promise<Reply> =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Cancelled', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
      w.onerror = () => reject(new Error('The speech worker could not start. Reload and try again.'));
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.type === 'progress') onProgress(data.message, data.fraction);
        else if (data.type === 'error') reject(new Error(data.message));
        else resolve(data);
      };
      w.postMessage(work, work.type === 'window' ? [work.audio.buffer] : []);
    });

  const run = async (): Promise<void> => {
    if (!file) return;
    stopWorker();
    const controller = new AbortController();
    abort.current = controller;
    const w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module', name: 'whisper' });
    worker.current = w;
    setCues([]);
    setError(null);
    setStatus({ kind: 'running', message: 'Loading the speech model…', fraction: 0 });
    try {
      await ask(
        w,
        { type: 'load' },
        (message, fraction) => setStatus({ kind: 'running', message, fraction: (fraction ?? 0) * 0.15 }),
        controller.signal,
      );
      let decoded = 0;
      const { decodeForWhisper } = await import('./audio');
      await decodeForWhisper(
        file,
        async (audio, start) => {
          const end = start + audio.length / 16000;
          setStatus({
            kind: 'running',
            message: `Transcribing ${formatTime(start, 0)}–${formatTime(end, 0)}…`,
            fraction: 0.15 + decoded * 0.85,
          });
          const reply = await ask(
            w,
            { type: 'window', audio, start, language, translate: translate && language !== 'english' },
            () => {},
            controller.signal,
          );
          if (controller.signal.aborted) return;
          if (reply.type === 'segments') setCues((prev) => [...prev, ...reply.segments.filter((s) => s.text)]);
        },
        (fraction) => {
          decoded = fraction;
        },
        controller.signal,
      );
      if (!controller.signal.aborted) setStatus({ kind: 'done' });
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
      setStatus({ kind: 'idle' });
    } finally {
      if (worker.current === w) {
        w.terminate();
        worker.current = null;
      }
    }
  };

  const cancel = (): void => {
    stopWorker();
    setStatus({ kind: 'idle' });
  };

  const save = (format: CaptionFormat): void => {
    if (!file) return;
    const text = formatCues(cues, format);
    downloadBlob(
      new Blob([text], { type: `${CAPTION_MIME[format]};charset=utf-8` }),
      captionFilename(file.name.replace(/\.[^.]+$/, ''), '', format),
    );
  };

  const copy = async (): Promise<void> => {
    if (!(await copyText(formatCues(cues, 'txt')))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const running = status.kind === 'running';
  const longOnTouch = !finePointer && duration > LONG_ON_TOUCH_SEC;

  return (
    <div className="space-y-6">
      <ToolPageHeader
        toolId={tool.id}
        title={tool.name}
        description={tool.description}
        category="media"
        categoryLabel="Video & Audio"
      />

      {error && <ErrorBanner message={error} />}

      {!file ? (
        <DropZone
          onFilesAdded={(files) => files[0] && open(files[0])}
          acceptedExtensions={tool.inputs.extensions}
          maxFileSizeMB={tool.limits.maxFileSizeMB}
          multiple={false}
          categoryName="an audio or video file"
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <section
            aria-label="Transcript"
            className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium text-foreground" title={file.name}>
                {file.name}
                <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground">
                  {duration ? `${formatTime(duration, 0)} · ` : ''}
                  {formatBytes(file.size)}
                </span>
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => {
                  stopWorker();
                  setFile(null);
                  setError(null);
                  setStatus({ kind: 'idle' });
                }}
                disabled={running}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Choose another file
              </Button>
            </div>
            {cues.length ? (
              <ol
                className="max-h-[60vh] space-y-2 overflow-y-auto pr-1"
                data-testid="transcript"
                aria-live="polite"
                tabIndex={0}
                aria-label="Transcript lines"
              >
                {cues.map((c, i) => (
                  <li key={i} className="grid grid-cols-[4.5rem_1fr] gap-2 text-sm">
                    <span className="pt-0.5 font-mono text-[11px] text-muted-foreground">{formatTime(c.start, 0)}</span>
                    <span className="text-foreground">{c.text}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="flex min-h-40 items-center justify-center rounded-btn bg-muted p-6 text-center text-sm text-muted-foreground">
                {running
                  ? 'The transcript appears here as it is written.'
                  : 'Choose the language (or let Whisper detect it) and press Transcribe.'}
              </p>
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Speech">
              <div className="space-y-1.5">
                <label htmlFor={langId} className="block text-xs text-muted-foreground">
                  Language
                </label>
                <select
                  id={langId}
                  value={language}
                  disabled={running}
                  onChange={(e) => setLanguage(e.target.value)}
                  className={`${inputClass} font-sans`}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <label htmlFor={translateId} className="flex items-center gap-2 text-xs text-foreground">
                <input
                  id={translateId}
                  type="checkbox"
                  checked={translate}
                  disabled={running || language === 'english'}
                  onChange={(e) => setTranslate(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                Translate into English
              </label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Runs on this device with Whisper tiny. The first time, the {MODEL_MB} MB model is downloaded from this
                site and kept by your browser. Clear, single-speaker audio works best.
              </p>
              {longOnTouch && (
                <p className="text-[11px] leading-relaxed text-warning" data-testid="memory-warning">
                  This recording is long for a phone or tablet: it may take a while and use a lot of memory. Keep the
                  screen on, or use a computer.
                </p>
              )}
            </Panel>

            <Panel title="Transcribe">
              {running ? (
                <div className="space-y-2" aria-live="polite">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      {status.message}
                    </span>
                    <span className="font-mono">{Math.round(status.fraction * 100)}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Transcribing"
                    aria-valuenow={Math.round(status.fraction * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1 w-full overflow-hidden rounded-full bg-border"
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-200"
                      style={{ width: `${status.fraction * 100}%` }}
                    />
                  </div>
                  <Button variant="secondary" size="sm" className="h-8 w-full gap-1.5 text-xs" onClick={cancel}>
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button className="h-10 w-full gap-2" onClick={() => void run()}>
                  <Mic className="h-4 w-4" />
                  {cues.length ? 'Transcribe again' : 'Transcribe'}
                </Button>
              )}
              {status.kind === 'done' && !cues.length && (
                <p className="text-[11px] text-muted-foreground">No speech was found.</p>
              )}
            </Panel>

            {cues.length > 0 && !running && (
              <Panel title="Export">
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Download transcript">
                  {(['txt', 'srt', 'vtt'] as const).map((f) => (
                    <Button
                      key={f}
                      variant="secondary"
                      size="sm"
                      className="h-8 gap-1 text-xs"
                      onClick={() => save(f)}
                      aria-label={`Download ${f.toUpperCase()}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {f.toUpperCase()}
                    </Button>
                  ))}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 w-full gap-1.5 text-xs"
                  onClick={() => void copy()}
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? 'Copied' : 'Copy text'}
                </Button>
              </Panel>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
