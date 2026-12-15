import * as React from 'react';
import { Circle, FolderOpen, Mic, Pause, Play, RotateCcw, Save, Square } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { ConvertResult } from '@/features/engines/types';
import { clampRange, formatTime } from '@/features/engines/media/mediaMath';
import { Chip, JobStatus, Panel, TimeField } from '@/tools/media-trim/shared';
import { useJob, useObjectUrl } from '@/tools/media-trim/hooks';
import { MIN_LENGTH, Timeline } from '@/tools/media-trim/Timeline';
import { useSelectionPlayer } from '@/tools/media-trim/useSelectionPlayer';
import { micErrorMessage, pickAudioMime, voiceName, type VoiceFormat } from './voice';

type Phase = 'idle' | 'recording' | 'paused' | 'recorded';

const FORMATS: { value: VoiceFormat; label: string }[] = [
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A' },
  { value: 'wav', label: 'WAV' },
  { value: 'ogg', label: 'OGG' },
];

export default function VoiceRecorderPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [phase, setPhase] = React.useState<Phase>('idle');
  const [format, setFormat] = React.useState<VoiceFormat>('mp3');
  const [error, setError] = React.useState<string | null>(null);
  const [elapsed, setElapsed] = React.useState(0);
  const [file, setFile] = React.useState<File | null>(null);
  const [duration, setDuration] = React.useState(0);
  const [range, setRange] = React.useState({ start: 0, end: 0 });
  const url = useObjectUrl(file);
  const job = useJob<ConvertResult>();
  const [audio, setAudio] = React.useState<HTMLAudioElement | null>(null);
  const player = useSelectionPlayer(audio, range.start, range.end);
  const stream = React.useRef<MediaStream | null>(null);
  const recorder = React.useRef<MediaRecorder | null>(null);
  // Set while the microphone is being asked for, and false once the page has gone.
  const starting = React.useRef(false);
  const mounted = React.useRef(true);
  // Seconds recorded before the latest resume, and when that resume was, so pauses don't count.
  const banked = React.useRef(0);
  const resumedAt = React.useRef<number | null>(null);
  const recorded = React.useCallback(
    (): number => banked.current + (resumedAt.current === null ? 0 : (Date.now() - resumedAt.current) / 1000),
    [],
  );
  const openRef = React.useRef<HTMLInputElement | null>(null);
  const supported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  React.useEffect(() => {
    if (phase !== 'recording') return;
    const timer = window.setInterval(() => setElapsed(recorded()), 250);
    return () => window.clearInterval(timer);
  }, [phase, recorded]);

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
    if (starting.current || recorder.current) return;
    setError(null);
    job.reset();
    const choice = pickAudioMime((t) => MediaRecorder.isTypeSupported(t));
    if (!choice) {
      setError('This browser cannot record sound.');
      return;
    }
    let mic: MediaStream;
    starting.current = true;
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (err) {
      if (mounted.current) setError(micErrorMessage(err));
      return;
    } finally {
      starting.current = false;
    }
    if (!mounted.current) {
      // The page closed while the permission prompt was open: let the microphone go.
      mic.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.current = mic;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(mic, { mimeType: choice.mime, audioBitsPerSecond: 128_000 });
    recorder.current = rec;
    const began = new Date();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      mic.getTracks().forEach((t) => t.stop());
      stream.current = null;
      recorder.current = null;
      const blob = new Blob(chunks, { type: choice.mime.split(';')[0] });
      if (!blob.size) {
        setPhase('idle');
        setError('Nothing was recorded.');
        return;
      }
      load(new File([blob], voiceName(began, choice.ext), { type: blob.type }), banked.current);
    };
    banked.current = 0;
    resumedAt.current = Date.now();
    rec.start(1000);
    setElapsed(0);
    setPhase('recording');
  };

  const pauseOrResume = (): void => {
    const rec = recorder.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      banked.current = recorded();
      resumedAt.current = null;
      setElapsed(banked.current);
      setPhase('paused');
    } else if (rec.state === 'paused') {
      rec.resume();
      resumedAt.current = Date.now();
      setPhase('recording');
    }
  };

  const stop = (): void => {
    const rec = recorder.current;
    if (!rec || rec.state === 'inactive') return;
    banked.current = recorded();
    resumedAt.current = null;
    rec.stop();
  };

  const discard = (): void => {
    job.reset();
    player.pause();
    setFile(null);
    setPhase('idle');
    setElapsed(0);
  };

  const setSelection = (s: number, e: number): void => {
    setRange(clampRange(s, e, duration, MIN_LENGTH));
    job.reset();
  };

  const save = (): void => {
    if (!file) return;
    player.pause();
    void job.start(async (ctx) => {
      const { trimAudio } = await import('@/features/engines/media/trim');
      return trimAudio(file, { start: range.start, end: range.end, fadeIn: 0, fadeOut: 0, format }, ctx);
    });
  };

  const live = phase === 'recording' || phase === 'paused';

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
              {live ? (
                <>
                  <p
                    className="flex items-center gap-2 font-mono text-2xl text-foreground"
                    aria-live="polite"
                    data-testid="recording-timer"
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${phase === 'recording' ? 'animate-pulse bg-destructive' : 'bg-muted-foreground'}`}
                      aria-hidden="true"
                    />
                    {formatTime(elapsed, 0)}
                    {phase === 'paused' && <span className="text-sm text-muted-foreground">Paused</span>}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="secondary" className="h-10 gap-2" onClick={pauseOrResume}>
                      {phase === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                      {phase === 'paused' ? 'Resume' : 'Pause'}
                    </Button>
                    <Button className="h-10 gap-2" onClick={stop}>
                      <Square className="h-4 w-4" />
                      Stop
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Mic className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
                  <p className="max-w-sm text-sm text-muted-foreground">
                    {supported
                      ? 'Record from your microphone. The recording stays on this device until you save it.'
                      : 'This browser cannot record sound. Try an up-to-date Chrome, Edge, Firefox or Safari. You can still open a recording here to trim it.'}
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
                    accept={tool.inputs.extensions.map((e) => `.${e}`).concat(tool.inputs.mimeTypes).join(',')}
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
              <audio ref={setAudio} src={url} aria-label="Recording preview" preload="auto" className="hidden" />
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
        </section>

        <aside className="space-y-4">
          <Panel title="Save as">
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Audio format">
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
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              MP3 and M4A play everywhere. WAV is uncompressed, for editing. OGG is the smallest.
            </p>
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
