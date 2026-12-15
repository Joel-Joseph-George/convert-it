/**
 * "Open with → ConvertIt" (desktop Chrome/Edge, once installed): the manifest's
 * `file_handlers` open /share?opened=1 and the browser hands the files to the
 * Launch Queue. We keep them here until the share page picks a tool for them.
 */

interface FileHandleLike {
  kind?: string;
  getFile: () => Promise<File>;
}

export interface LaunchParamsLike {
  files?: readonly FileHandleLike[];
}

interface LaunchQueueLike {
  setConsumer: (consumer: (params: LaunchParamsLike) => void) => void;
}

let launched: File[] | null = null;
let waiters: ((files: File[]) => void)[] = [];

/** Files from a launch, as `File`s (folders and unreadable handles are skipped). */
export async function filesFromLaunch(params: LaunchParamsLike): Promise<File[]> {
  const handles = (params.files ?? []).filter((h) => h.kind === undefined || h.kind === 'file');
  const files = await Promise.all(handles.map((h) => h.getFile().catch(() => null)));
  return files.filter((f): f is File => f !== null);
}

function deliver(files: File[]): void {
  launched = files;
  const ready = waiters;
  waiters = [];
  for (const resolve of ready) resolve(files);
}

/**
 * Listen for files the browser opens with ConvertIt. `onFiles` runs after each
 * launch that brought files, so the app can move to the share page if needed.
 */
export function initLaunchQueue(onFiles: () => void, win: Window = window): void {
  const queue = (win as Window & { launchQueue?: LaunchQueueLike }).launchQueue;
  if (!queue || typeof queue.setConsumer !== 'function') return;
  queue.setConsumer((params) => {
    void filesFromLaunch(params).then((files) => {
      if (files.length === 0) return;
      deliver(files);
      onFiles();
    });
  });
}

/**
 * The opened files, cleared once taken. With `wait`, waits up to `timeoutMs`
 * for them to arrive (the page can load before the browser hands them over).
 */
export function takeLaunchedFiles(wait = false, timeoutMs = 3000): Promise<File[]> {
  const take = (): File[] => {
    const files = launched ?? [];
    launched = null;
    return files;
  };
  if (launched || !wait) return Promise.resolve(take());
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiters = waiters.filter((w) => w !== onReady);
      resolve(take());
    }, timeoutMs);
    const onReady = (): void => {
      clearTimeout(timer);
      resolve(take());
    };
    waiters.push(onReady);
  });
}
