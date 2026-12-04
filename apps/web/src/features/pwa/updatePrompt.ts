import { create } from 'zustand';

interface UpdateState {
  /** A new version is installed and waiting for the user to reload. */
  available: boolean;
  dismissed: boolean;
  dismiss: () => void;
  /** Activate the waiting worker, then reload once it has taken over. */
  apply: () => void;
}

let waitingWorker: ServiceWorker | null = null;

export const useUpdateStore = create<UpdateState>((set) => ({
  available: false,
  dismissed: false,
  dismiss: () => set({ dismissed: true }),
  apply: () => {
    if (!waitingWorker) {
      window.location.reload();
      return;
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  },
}));

function offer(worker: ServiceWorker): void {
  waitingWorker = worker;
  useUpdateStore.setState({ available: true, dismissed: false });
}

/** How often an open tab checks for a new deploy. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Watch a registration for a new worker. A worker that installs while this
 * page is already controlled is an update: it waits (see public/sw.js) and the
 * user is asked to reload. The first install has no controller and is not an
 * update.
 */
export function watchForUpdates(registration: ServiceWorkerRegistration): () => void {
  const controlled = (): boolean => Boolean(navigator.serviceWorker.controller);
  if (registration.waiting && controlled()) offer(registration.waiting);

  const onUpdateFound = (): void => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && controlled()) offer(worker);
    });
  };
  registration.addEventListener('updatefound', onUpdateFound);

  const check = (): void => {
    void registration.update().catch(() => undefined);
  };
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') check();
  };
  const timer = window.setInterval(check, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    registration.removeEventListener('updatefound', onUpdateFound);
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/**
 * A lazy chunk from an older deploy failed to load (it is gone from the
 * server). Offer the same reload rather than leaving the user stuck.
 */
export function offerReloadOnStaleChunks(): void {
  window.addEventListener('vite:preloadError', () => {
    useUpdateStore.setState({ available: true, dismissed: false });
  });
}
