import * as React from 'react';
import { Circle, FolderOpen, Pause, Play, RotateCcw, Save, Square } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { ConvertResult } from '@/features/engines/types';
import { clampRange, formatTime } from '@/features/engines/media/mediaMath';
import { Chip, JobStatus, Panel, TimeField } from '@/tools/media-trim/shared';
import { useJob, useObjectUrl } from '@/tools/media-trim/hooks';
import { MIN_LENGTH, Timeline } from '@/tools/media-trim/Timeline';
import { useSelectionPlayer } from '@/tools/media-trim/useSelectionPlayer';
import {
  captureErrorMessage,
  pickRecorderMime,
  recordingName,
  startCapture,
  type Capture,
  type RecordingFormat,
} from './recorder';

type Phase = 'idle' | 'recording' | 'recorded';

export default function ScreenRecorderPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [phase, setPhase] = React.useState<Phase>('idle');
  const [systemAudio, setSystemAudio] = React.useState(true);
  const [mic, setMic] = React.useState(false);
  const [format, setFormat] = React.useState<RecordingFormat>('webm');
  const [error, setError] = React.useState<string | null>(null);
  const [elapsed, setElapsed] = React.useState(0);
  const [file, setFile] = React.useState<File | null>(null);
  const [duration, setDuration] = React.useState(0);
  const [range, setRange] = React.useState({ start: 0, end: 0 });
  const [notes, setNotes] = React.useState<string[]>([]);
  const url = useObjectUrl(file);
  const job = useJob<ConvertResult>();
  const [video, setVideo] = React.useState<HTMLVideoElement | null>(null);
  const player = useSelectionPlayer(video, range.start, range.end);
  const capture = React.useRef<Capture | null>(null);
  const recorder = React.useRef<MediaRecorder | null>(null);
  const openRef = React.useRef<HTMLInputElement | null>(null);
  const supported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getDisplayMedia) &&
    typeof MediaRecorder !== 'undefined';

  // Stop capturing if the page closes mid-recording.
  React.useEffect(
    () => () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      capture.current?.stop();
    },
    [],
  );

  React.useEffect(() => {
    if (phase !== 'recording') return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed((Date.now() - started) / 1000), 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const load = (f: File, fallbackDuration = 0): void => {
    job.reset();
    setFile(f);
    setPhase('recorded');
    setDuration(fallbackDuration);
    setRange({ start: 0, end: fallbackDuration });
    // MediaRecorder files have no duration in their header; Mediabunny reads it from the packets.
    void import('@/features/engines/media/common')
      .then(({ probeMedia }) => probeMedia(f))
      .then((info) => {
        const d = info?.duration || fallbackDuration;
        if (d > 0) {
          setDuration(d);
          // Keep a selection the user already made while this was loading; only an
          // untouched (whole-recording) selection grows to the real length.
          setRange((prev) =>
            prev.start === 0 && prev.end === fallbackDuration
              ? { start: 0, end: d }
              : clampRange(prev.start, Math.min(prev.end, d), d, MIN_LENGTH),
          );
        }
      })
      .catch(() => {});
  };

  const start = async (): Promise<void> => {
    setError(null);
    job.reset();
    const choice = pickRecorderMime(format, (t) => MediaRecorder.isTypeSupported(t));
    if (!choice) {
      setError('This browser cannot record video.');
      return;
    }
    let cap: Capture;
    try {
      cap = await startCapture({ systemAudio, mic });
    } catch (err) {
      setError(captureErrorMessage(err));
      return;
    }
    capture.current = cap;
    const missing: string[] = [];
    if (systemAudio && !cap.hasSystemAudio)
      missing.push(
        'No system sound was shared (some browsers only share it for tabs, or when you tick "Share audio").',
      );
    setNotes(missing);
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(cap.stream, { mimeType: choice.mime, videoBitsPerSecond: 5_000_000 });
    recorder.current = rec;
    const began = Date.now();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      cap.stop();
      capture.current = null;
      recorder.current = null;
      const blob = new Blob(chunks, { type: choice.mime.split(';')[0] });
      if (!blob.size) {
        setPhase('idle');
        setError('Nothing was recorded.');
        return;
      }
      load(
        new File([blob], recordingName(new Date(began), choice.container), { type: blob.type }),
        (Date.now() - began) / 1000,
      );
    };
    // The browser's own "Stop sharing" button ends the video track.
    cap.stream.getVideoTracks()[0]?.addEventListener('ended', () => rec.state !== 'inactive' && rec.stop());
    rec.start(1000);
    setElapsed(0);
    setPhase('recording');
  };

  const stop = (): void => {
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
  };

  const discard = (): void => {
    job.reset();
    setFile(null);
    setPhase('idle');
    setNotes([]);
  };

  const setSelection = (s: number, e: number): void => {
    setRange(clampRange(s, e, duration, MIN_LENGTH));
    job.reset();
  };

  const save = (): void => {
    if (!file) return;
    player.pause();
    void job.start(async (ctx) => {
      const { saveRecording } = await import('./recorder');
      return saveRecording(file, { ...range, duration, format }, ctx);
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

      {(error || job.error) && <ErrorBanner message={(error ?? job.error) as string} />}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <section
          aria-label="Recording"
          className="min-w-0 space-y-4 rounded-card border border-border bg-card p-3 sm:p-4"
        >
          {phase !== 'recorded' && (
            <div className="flex min-h-56 flex-col items-center justify-center gap-4 rounded-btn bg-muted p-6 text-center">
              {phase === 'recording' ? (
                <>
                  <p
                    className="flex items-center gap-2 font-mono text-2xl text-foreground"
                    aria-live="polite"
                    data-testid="recording-timer"
                  >
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
                    {formatTime(elapsed, 0)}
                  </p>
                  <Button variant="secondary" className="h-10 gap-2" onClick={stop}>
                    <Square className="h-4 w-4" />
                    Stop recording
                  </Button>
                </>
              ) : (
                <>
                  <p className="max-w-sm text-sm text-muted-foreground">
                    {supported
                      ? 'Pick a screen, window or tab to record. The recording stays on this device until you save it.'
                      : 'Screen recording needs a desktop browser (Chrome, Edge, Firefox or Safari on a computer). Phones and tablets do not let websites record the screen. You can still open a recording here to trim it.'}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button className="h-10 gap-2" onClick={() => void start()} disabled={!supported}>
                      <Circle className="h-4 w-4 fill-current" />
                      Start recording
                    </Button>
                    <Button variant="secondary" className="h-10 gap-2" onClick={() => openRef.current?.click()}>
                      <FolderOpen className="h-4 w-4" />
                      Open a recording
                    </Button>
                  </div>
                  <input
                    ref={openRef}
                    type="file"
                    accept=".webm,.mp4,video/webm,video/mp4"
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Open a recording to trim"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) load(f);
                      e.target.value = '';
                    }}
                  />
                </>
              )}
            </div>
          )}

          {phase === 'recorded' && file && url && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-medium text-foreground" title={file.name}>
                  {file.name}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={discard}
                  disabled={job.running}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  New recording
                </Button>
              </div>
              <div className="overflow-hidden rounded-btn bg-muted">
                <video
                  ref={setVideo}
                  src={url}
                  aria-label="Recording preview"
                  className="mx-auto max-h-[60vh] w-full"
                  playsInline
                  preload="auto"
                />
              </div>
              {duration > 0 && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={player.toggleSelection}
                    >
                      {player.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {player.playing ? 'Pause' : 'Play selection'}
                    </Button>
                    <span className="ml-auto font-mono text-xs text-muted-foreground">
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
                    <TimeField
                      label="Start time"
                      value={range.start}
                      onCommit={(t) => setSelection(t, range.end)}
                      disabled={job.running}
                    />
                    <TimeField
                      label="End time"
                      value={range.end}
                      onCommit={(t) => setSelection(range.start, t)}
                      disabled={job.running}
                    />
                  </div>
                </>
              )}
            </>
          )}
          {notes.map((n) => (
            <p key={n} className="text-[11px] leading-relaxed text-warning">
              {n}
            </p>
          ))}
        </section>

        <aside className="space-y-4">
          <Panel title="Sound">
            <Toggle
              label="System or tab sound"
              checked={systemAudio}
              onChange={setSystemAudio}
              disabled={phase === 'recording'}
            />
            <Toggle label="Microphone" checked={mic} onChange={setMic} disabled={phase === 'recording'} />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              System sound can be shared in Chrome and Edge: for a whole screen on Windows and ChromeOS, and for a
              single tab everywhere. Other browsers record the picture and the microphone only.
            </p>
          </Panel>
          <Panel title="Save as">
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Video format">
              <Chip
                selected={format === 'webm'}
                onClick={() => {
                  setFormat('webm');
                  job.reset();
                }}
                disabled={job.running || phase === 'recording'}
              >
                WebM
              </Chip>
              <Chip
                selected={format === 'mp4'}
                onClick={() => {
                  setFormat('mp4');
                  job.reset();
                }}
                disabled={job.running || phase === 'recording'}
              >
                MP4
              </Chip>
            </div>
            {phase === 'recorded' && (
              <>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Length</dt>
                  <dd className="text-right font-mono text-foreground" data-testid="selection-length">
                    {formatTime(range.end - range.start)}
                  </dd>
                </dl>
                {!job.running && (
                  <Button className="h-10 w-full gap-2" onClick={save} disabled={!file || duration <= 0}>
                    <Save className="h-4 w-4" />
                    Save recording
                  </Button>
                )}
                <JobStatus job={job} label="Saving…" />
              </>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}): React.ReactElement {
  const id = React.useId();
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-xs text-foreground">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[var(--primary)]"
      />
      {label}
    </label>
  );
}
