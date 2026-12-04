import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useUpdateStore, watchForUpdates } from '@/features/pwa/updatePrompt';
import { UpdateToast } from '@/features/pwa/UpdateToast';

class FakeWorker extends EventTarget {
  state = 'installing';
  postMessage = vi.fn();
  install(): void {
    this.state = 'installed';
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(async () => undefined);
  newWorker(): FakeWorker {
    const worker = new FakeWorker();
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
    return worker;
  }
}

const container = new EventTarget() as EventTarget & { controller: object | null };

function setController(controller: object | null): void {
  container.controller = controller;
}

describe('update prompt', () => {
  let stop: () => void = () => undefined;

  beforeEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
    useUpdateStore.setState({ available: false, dismissed: false });
  });
  afterEach(() => stop());

  it('does not prompt on the first install', () => {
    setController(null);
    const reg = new FakeRegistration();
    stop = watchForUpdates(reg as unknown as ServiceWorkerRegistration);
    reg.newWorker().install();
    expect(useUpdateStore.getState().available).toBe(false);
  });

  it('prompts when a new worker installs under an open page, and reloads only when asked', () => {
    setController({});
    const reg = new FakeRegistration();
    stop = watchForUpdates(reg as unknown as ServiceWorkerRegistration);
    const worker = reg.newWorker();
    act(() => worker.install());
    render(<UpdateToast />);
    expect(screen.getByText('A new version of ConvertIt is ready.')).toBeInTheDocument();
    expect(worker.postMessage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('offers an update that was already waiting when the page loaded', () => {
    setController({});
    const reg = new FakeRegistration();
    reg.waiting = new FakeWorker();
    stop = watchForUpdates(reg as unknown as ServiceWorkerRegistration);
    expect(useUpdateStore.getState().available).toBe(true);
  });

  it('"Later" hides the prompt', () => {
    act(() => useUpdateStore.setState({ available: true }));
    render(<UpdateToast />);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText('A new version of ConvertIt is ready.')).toBeNull();
  });

  it('checks for a new deploy when the tab becomes visible again', () => {
    setController({});
    const reg = new FakeRegistration();
    stop = watchForUpdates(reg as unknown as ServiceWorkerRegistration);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalled();
  });
});
