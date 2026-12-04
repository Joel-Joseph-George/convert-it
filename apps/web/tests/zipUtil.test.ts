import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { createZipArchive, dedupeZipNames, saveZip, streamZip, totalZipBytes } from '@/features/engines/zipUtil';

async function unzip(blob: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

describe('Zip Utility (fflate)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });

  it('zips strings, bytes and Blobs, and unzips to the same contents', async () => {
    const big = new Uint8Array(4 * 1024 * 1024 + 4096); // Just over one 4 MB read slice.
    for (let i = 0; i < big.length; i++) big[i] = i % 251;
    const zip = await createZipArchive([
      { name: 'a.txt', data: 'Hello World 1' },
      { name: 'b.bin', data: new Uint8Array([1, 2, 3]) },
      { name: 'big.bin', data: new Blob([big]) },
      { name: 'empty.txt', data: new Blob([]) },
    ]);
    expect(zip.type).toBe('application/zip');
    const files = await unzip(zip);
    expect(strFromU8(files['a.txt'] as Uint8Array)).toBe('Hello World 1');
    expect([...(files['b.bin'] as Uint8Array)]).toEqual([1, 2, 3]);
    const out = files['big.bin'] as Uint8Array;
    expect(out.byteLength).toBe(big.byteLength);
    let same = true;
    for (let i = 0; i < big.length && same; i++) same = out[i] === big[i];
    expect(same).toBe(true);
    expect(files['empty.txt']?.byteLength).toBe(0);
  });

  it('renames duplicates instead of overwriting them', async () => {
    expect(dedupeZipNames(['a.webp', 'A.webp', 'a.webp'])).toEqual(['a.webp', 'A (1).webp', 'a (2).webp']);
    const files = await unzip(await createZipArchive([
      { name: 'x.txt', data: 'one' },
      { name: 'x.txt', data: 'two' },
    ]));
    expect(Object.keys(files).sort()).toEqual(['x (1).txt', 'x.txt']);
  });

  it('reports progress up to 100% and writes in chunks', async () => {
    const progress: number[] = [];
    const chunks: Uint8Array[] = [];
    await streamZip([{ name: 'f.bin', data: new Blob([new Uint8Array(5 * 1024 * 1024)]) }], (c) => { chunks.push(c); }, (f) => progress.push(f));
    expect(progress.at(-1)).toBe(1);
    expect(chunks.length).toBeGreaterThan(1);
    expect(totalZipBytes([{ name: 'a', data: 'abc' }, { name: 'b', data: new Blob(['de']) }])).toBe(5);
  });

  it('writes straight to the picked file when the browser allows it', async () => {
    const written: Uint8Array[] = [];
    const writable = { write: vi.fn(async (c: Uint8Array) => { written.push(c); }), close: vi.fn(async () => {}), abort: vi.fn(async () => {}) };
    (window as { showSaveFilePicker?: unknown }).showSaveFilePicker = vi.fn(async () => ({ createWritable: async () => writable }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    expect(await saveZip([{ name: 'a.txt', data: 'hi' }], 'out.zip')).toBe(true);
    expect(writable.close).toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    const files = unzipSync(new Uint8Array(await new Blob(written as BlobPart[]).arrayBuffer()));
    expect(strFromU8(files['a.txt'] as Uint8Array)).toBe('hi');
  });

  it('does nothing when the user cancels the file picker', async () => {
    (window as { showSaveFilePicker?: unknown }).showSaveFilePicker = vi.fn(async () => {
      throw new DOMException('cancelled', 'AbortError');
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    expect(await saveZip([{ name: 'a.txt', data: 'hi' }], 'out.zip')).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it('falls back to a normal download without a file picker', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:zip');
    expect(await saveZip([{ name: 'a.txt', data: 'hi' }], 'out.zip')).toBe(true);
    expect(click).toHaveBeenCalled();
  });
});
