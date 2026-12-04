import * as React from 'react';
import type { ConvertContext, ConvertResult } from '@/features/engines/types';

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface Job<R extends ConvertResult> {
  running: boolean;
  progress: number;
  error: string | null;
  result: R | null;
  start: (work: (ctx: ConvertContext) => Promise<R>) => Promise<void>;
  cancel: () => void;
  reset: () => void;
  setError: (message: string | null) => void;
}

/** Progress, cancel, error and result of one export, shared by the three pages. */
export function useJob<R extends ConvertResult>(): Job<R> {
  const [running, setRunning] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<R | null>(null);
  const controller = React.useRef<AbortController | null>(null);

  React.useEffect(() => () => controller.current?.abort(), []);

  const start = React.useCallback(async (work: (ctx: ConvertContext) => Promise<R>) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    setProgress(0);
    setError(null);
    setResult(null);
    try {
      const res = await work({ onProgress: (p) => !abort.signal.aborted && setProgress(p), signal: abort.signal });
      if (!abort.signal.aborted) setResult(res);
    } catch (err) {
      if (!abort.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setRunning(false);
      }
    }
  }, []);

  const cancel = React.useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
    setProgress(0);
  }, []);

  const reset = React.useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
    setProgress(0);
    setError(null);
    setResult(null);
  }, []);

  return { running, progress, error, result, start, cancel, reset, setError };
}

/** Object URL for a file that is revoked when the file changes or the page closes. */
export function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}
