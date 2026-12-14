import * as React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ResizeOptions } from '@/components/tool/ResizeOptions';
import { ChainEditor } from '@/components/tool/ConversionWorkflow';
import { defaultStep, type Step } from '@/features/workflows/conversion';
import { getToolById } from '@/features/registry/tools';

type Values = Record<string, string | number | boolean>;

/** Holds the options like the queue store does, so patches build on each other. */
function Harness({ initial, source, count, onValues }: { initial: Values; source?: File; count?: number; onValues?: (v: Values) => void }) {
  const [values, setValues] = React.useState(initial);
  React.useEffect(() => {
    onValues?.(values);
  }, [values, onValues]);
  return <ResizeOptions values={values} onPatch={(patch) => setValues((v) => ({ ...v, ...patch }))} source={source} count={count} />;
}

const defaults = (): Values => {
  const tool = getToolById('image-resize');
  if (!tool) throw new Error('missing tool');
  return defaultStep(tool).options;
};

describe('ResizeOptions (#102)', () => {
  beforeEach(() => {
    // jsdom has no image decoding: every picture is 1200 × 800.
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 800, close: () => undefined })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('switches between Percentage and Pixels', () => {
    render(<Harness initial={defaults()} />);
    expect(screen.getByLabelText('Scale percentage')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Pixels (px)'));
    expect(screen.getByLabelText('Width (px)')).toBeInTheDocument();
    expect(screen.getByLabelText('Height (px)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lock aspect ratio' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('fills the fields from the image and keeps the ratio while locked', async () => {
    let latest: Values = {};
    render(<Harness initial={{ ...defaults(), mode: 'pixels' }} source={new File(['x'], 'a.png')} onValues={(v) => (latest = v)} />);
    const width = screen.getByLabelText('Width (px)');
    const height = screen.getByLabelText('Height (px)');
    await waitFor(() => expect(width).toHaveValue(1200));
    expect(height).toHaveValue(800);
    expect(screen.getByTestId('resize-preview')).toHaveTextContent('1200 × 800 px → 1200 × 800 px');

    fireEvent.change(width, { target: { value: '600' } });
    expect(height).toHaveValue(400);
    expect(screen.getByTestId('resize-preview')).toHaveTextContent('1200 × 800 px → 600 × 400 px');
    fireEvent.change(height, { target: { value: '200' } });
    expect(width).toHaveValue(300);
    expect(latest).toMatchObject({ width: 300, height: 200, anchor: 'height', lockAspect: true });
  });

  it('lets the sides go their own way when unlocked, and re-pairs when locked again', async () => {
    let latest: Values = {};
    render(<Harness initial={{ ...defaults(), mode: 'pixels' }} source={new File(['x'], 'a.png')} onValues={(v) => (latest = v)} />);
    await waitFor(() => expect(screen.getByLabelText('Width (px)')).toHaveValue(1200));
    const lock = screen.getByRole('button', { name: 'Lock aspect ratio' });
    fireEvent.click(lock);
    expect(lock).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(screen.getByLabelText('Width (px)'), { target: { value: '500' } });
    expect(screen.getByLabelText('Height (px)')).toHaveValue(800);
    expect(latest).toMatchObject({ width: 500, height: 800, lockAspect: false });
    fireEvent.click(lock);
    expect(latest).toMatchObject({ width: 500, height: 333, lockAspect: true, anchor: 'width' });
  });

  it('shows what is wrong with empty, zero and decimal sizes', async () => {
    render(<Harness initial={{ ...defaults(), mode: 'pixels' }} source={new File(['x'], 'a.png')} />);
    const width = screen.getByLabelText('Width (px)');
    await waitFor(() => expect(width).toHaveValue(1200));
    fireEvent.change(width, { target: { value: '' } });
    expect(screen.getByText('Enter a width in pixels.')).toBeInTheDocument();
    expect(width).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(width, { target: { value: '0' } });
    expect(screen.getByText('Enter a width in pixels.')).toBeInTheDocument();
    fireEvent.change(width, { target: { value: '10.5' } });
    expect(screen.getByText('Width must be a whole number of pixels.')).toBeInTheDocument();
    fireEvent.change(width, { target: { value: '640' } });
    expect(screen.queryByText(/must be|Enter a/)).toBeNull();
  });

  it('explains batch rules for several images', async () => {
    const source = new File(['x'], 'a.png');
    const { unmount } = render(<Harness initial={{ ...defaults(), mode: 'pixels' }} source={source} count={3} />);
    await waitFor(() => expect(screen.getByTestId('resize-preview')).toHaveTextContent(/All 3 images will be 1200 px wide, each keeping its own shape/));
    unmount();
    render(<Harness initial={{ ...defaults(), mode: 'pixels', lockAspect: false, width: 512, height: 512 }} source={source} count={3} />);
    await waitFor(() => expect(screen.getByTestId('resize-preview')).toHaveTextContent('All 3 images will be exactly 512 × 512 px.'));
  });

  it('keeps values the user loaded from a preset instead of overwriting them with the image size', async () => {
    render(<Harness initial={{ ...defaults(), mode: 'pixels', width: 320, height: 100, lockAspect: false }} source={new File(['x'], 'a.png')} />);
    await act(async () => undefined);
    expect(screen.getByLabelText('Width (px)')).toHaveValue(320);
    expect(screen.getByLabelText('Height (px)')).toHaveValue(100);
  });

  it('draws the same controls for a chained Resize step', async () => {
    const convert = getToolById('image-convert');
    const resize = getToolById('image-resize');
    if (!convert || !resize) throw new Error('missing tools');
    const first: Step = { ...defaultStep(convert), format: 'png' };
    let tail: Step[] = [{ ...defaultStep(resize), options: { ...defaultStep(resize).options, mode: 'pixels' } }];
    const { rerender } = render(<ChainEditor first={first} tail={tail} onChange={(t) => (tail = t)} source={new File(['x'], 'a.png')} count={1} />);
    await waitFor(() => expect(tail[0]?.options).toMatchObject({ width: 1200, height: 800 }));
    rerender(<ChainEditor first={first} tail={tail} onChange={(t) => (tail = t)} source={new File(['x'], 'a.png')} count={1} />);
    const width = screen.getByLabelText('Width (px)');
    fireEvent.change(width, { target: { value: '300' } });
    expect(tail[0]?.options).toMatchObject({ mode: 'pixels', width: 300, height: 200, anchor: 'width' });
    expect(screen.getByRole('button', { name: 'Lock aspect ratio' })).toBeInTheDocument();
  });
});
