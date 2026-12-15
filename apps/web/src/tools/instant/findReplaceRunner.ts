import { findReplace, type FindOptions, type FindResult } from './findReplaceCore';

/** How long one search may run before the worker is stopped. */
export const TIME_LIMIT_MS = 2000;

export class TimeoutError extends Error {
  constructor() {
    super(
      `The search took longer than ${TIME_LIMIT_MS / 1000} seconds and was stopped. The regular expression probably backtracks catastrophically (nested repeats like (a+)+); try a simpler pattern.`,
    );
    this.name = 'TimeoutError';
  }
}

export class SupersededError extends Error {
  constructor() {
    super('A newer search replaced this one.');
    this.name = 'SupersededError';
  }
}

interface WorkerLike {
  postMessage: (message: unknown) => void;
  terminate: () => void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror?: ((event: ErrorEvent) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

const defaultFactory: WorkerFactory = () => new Worker(new URL('./findReplace.worker.ts', import.meta.url), { type: 'module' });

/**
 * Runs searches in a worker with a time limit. Only one search runs at a time:
 * a new one stops the worker running the previous one (it may be stuck) and
 * starts a fresh worker.
 */
export class FindReplaceRunner {
  private worker: WorkerLike | null = null;
  private pending: { id: number; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private nextId = 1;

  constructor(
    private readonly factory: WorkerFactory = defaultFactory,
    private readonly timeLimit = TIME_LIMIT_MS,
  ) {}

  run(text: string, options: FindOptions): Promise<FindResult> {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new SupersededError());
      this.pending = null;
      this.stop();
    }
    const worker = (this.worker ??= this.factory());
    const id = this.nextId++;
    return new Promise<FindResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.id !== id) return;
        this.pending = null;
        this.stop();
        reject(new TimeoutError());
      }, this.timeLimit);
      this.pending = { id, reject, timer };
      worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; value?: FindResult; error?: string }>) => {
        const data = event.data;
        if (data.id !== id || this.pending?.id !== id) return;
        clearTimeout(timer);
        this.pending = null;
        if (data.ok && data.value) resolve(data.value);
        else reject(new Error(data.error ?? 'Search failed.'));
      };
      // A worker that fails to load or crashes is reported as such, not as a slow pattern.
      worker.onerror = (event: ErrorEvent) => {
        event.preventDefault();
        if (this.pending?.id !== id) return;
        clearTimeout(timer);
        this.pending = null;
        this.stop();
        reject(new Error('The search could not run. Reload the page and try again.'));
      };
      worker.postMessage({ id, text, options });
    });
  }

  /** Stop the worker (a stuck search included). The next run starts a new one. */
  stop(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

let shared: FindReplaceRunner | null = null;

/** Find & replace off the main thread when workers exist (the app), directly otherwise (unit tests). */
export function runFindReplace(text: string, options: FindOptions): Promise<FindResult> {
  if (typeof Worker === 'undefined') return Promise.resolve().then(() => findReplace(text, options));
  shared ??= new FindReplaceRunner();
  return shared.run(text, options);
}
