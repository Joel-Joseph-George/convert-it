import * as React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent } from '@testing-library/react';
import { filesFromLaunch, initLaunchQueue, takeLaunchedFiles, type LaunchParamsLike } from '@/features/share/launchInbox';
import { pickToolForFiles } from '@/features/share/shareInbox';
import { useInstallStore } from '@/features/pwa/installPrompt';
import { InstallHint, INSTALL_HINT_KEY } from '@/features/pwa/InstallHint';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

const handle = (name: string, kind = 'file') => ({ kind, getFile: () => Promise.resolve(new File(['x'], name)) });

describe('Open with → ConvertIt (#122)', () => {
  beforeEach(async () => {
    await takeLaunchedFiles();
  });

  it('turns launched handles into files, skipping folders and unreadable ones', async () => {
    const broken = { kind: 'file', getFile: () => Promise.reject(new Error('gone')) };
    const files = await filesFromLaunch({ files: [handle('a.pdf'), handle('photos', 'directory'), broken] });
    expect(files.map((f) => f.name)).toEqual(['a.pdf']);
    expect(await filesFromLaunch({})).toEqual([]);
  });

  it('hands launched files to the share page once, then clears them', async () => {
    let consumer: ((p: LaunchParamsLike) => void) | undefined;
    const win = { launchQueue: { setConsumer: (c: (p: LaunchParamsLike) => void) => (consumer = c) } } as unknown as Window;
    const onFiles = vi.fn();
    initLaunchQueue(onFiles, win);
    const waiting = takeLaunchedFiles(true, 2000);
    consumer?.({ files: [handle('scan.pdf')] });
    expect((await waiting).map((f) => f.name)).toEqual(['scan.pdf']);
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(await takeLaunchedFiles()).toEqual([]);
  });

  it('ignores an empty launch and gives up waiting after the timeout', async () => {
    let consumer: ((p: LaunchParamsLike) => void) | undefined;
    const win = { launchQueue: { setConsumer: (c: (p: LaunchParamsLike) => void) => (consumer = c) } } as unknown as Window;
    const onFiles = vi.fn();
    initLaunchQueue(onFiles, win);
    consumer?.({ files: [] });
    expect(await takeLaunchedFiles(true, 20)).toEqual([]);
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('does nothing in browsers without a launch queue', () => {
    expect(() => initLaunchQueue(() => {}, {} as Window)).not.toThrow();
  });

  it('routes opened files to the tool that fits', () => {
    const pick = (name: string) => pickToolForFiles([new File(['x'], name)])?.id;
    expect(pick('scan.pdf')).toBe('pdf-editor');
    expect(pick('IMG_0001.HEIC')).toBe('image-editor');
    expect(pick('notes.txt')).toBe('text-to-pdf');
    expect(pick('clip.webm')).toBe('video-convert');
    expect(pick('song.mp3')).toBe('audio-convert');
    expect(pick('sheet.xlsx')).toBe('excel-to-csv');
  });

  it('only lists file types in the manifest that some tool opens', () => {
    const manifest = JSON.parse(readFileSync(resolve(__dirname, '../public/manifest.webmanifest'), 'utf8')) as {
      file_handlers: { action: string; accept: Record<string, string[]> }[];
    };
    const extensions = manifest.file_handlers.flatMap((h) => Object.values(h.accept).flat());
    expect(extensions.length).toBeGreaterThan(30);
    for (const handler of manifest.file_handlers) expect(handler.action).toBe('/share?opened=1');
    for (const ext of extensions) expect(pickToolForFiles([new File(['x'], `f${ext}`)]), ext).not.toBeNull();
  });
});

describe('InstallHint', () => {
  beforeEach(() => {
    localStorage.clear();
    useInstallStore.setState({ mode: null, promptEvent: null });
  });

  it('stays hidden where the browser cannot install, and on iPhone/iPad', () => {
    const { container, rerender } = render(<InstallHint />);
    expect(container).toBeEmptyDOMElement();
    useInstallStore.setState({ mode: 'ios' });
    rerender(<InstallHint />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows where install is offered, and remembers being hidden', () => {
    useInstallStore.setState({ mode: 'prompt' });
    const { unmount } = render(<InstallHint />);
    expect(screen.getByText(/open files straight from WhatsApp/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How it works' })).toHaveAttribute('href', '/help/open-files');
    fireEvent.click(screen.getByRole('button', { name: 'Hide this tip' }));
    expect(screen.queryByText(/open files straight from WhatsApp/)).toBeNull();
    expect(localStorage.getItem(INSTALL_HINT_KEY)).toBe('1');
    unmount();
    render(<InstallHint />);
    expect(screen.queryByText(/open files straight from WhatsApp/)).toBeNull();
  });

  it('Install shows the browser install dialog', () => {
    const install = vi.fn(() => Promise.resolve(true));
    useInstallStore.setState({ mode: 'prompt', install });
    render(<InstallHint />);
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(install).toHaveBeenCalled();
  });
});
