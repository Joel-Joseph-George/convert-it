/// <reference lib="webworker" />
import * as utif from 'utif2';
import type { IFD } from 'utif2';
import { tiffPageSizes, type TiffLimits } from '@/features/engines/pdf/tiffPages';

// utif2 is CommonJS: bundlers may put its exports on `default`.
const UTIF = (utif as unknown as { default?: typeof utif }).default ?? utif;
/** utif2's decodeImage also takes the other directories (for JPEG tables); its types leave that out. */
const decodeImage = UTIF.decodeImage as (buffer: ArrayBuffer, ifd: IFD, ifds?: IFD[]) => void;

/**
 * Decodes TIFF pages away from the page. UTIF trusts the file's offsets and
 * counts, so a crafted TIFF could loop or eat memory: here that only stalls a
 * worker, which the caller terminates after a time limit. Pages are decoded
 * one at a time, when asked for, so only one page's pixels exist at once.
 */

export type TiffRequest =
  | { kind: 'open'; bytes: ArrayBuffer; limits: TiffLimits }
  | { kind: 'page'; index: number };

export type TiffReply =
  | { kind: 'opened'; count: number }
  | { kind: 'page'; index: number; width: number; height: number; rgba: Uint8Array }
  | { kind: 'error'; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let bytes: ArrayBuffer | null = null;
let ifds: IFD[] = [];
let pages: IFD[] = [];

scope.onmessage = ({ data }: MessageEvent<TiffRequest>) => {
  const post = (reply: TiffReply, transfer: Transferable[] = []) => scope.postMessage(reply, transfer);
  try {
    if (data.kind === 'open') {
      bytes = data.bytes;
      ifds = UTIF.decode(bytes);
      pages = tiffPageSizes(ifds, data.limits).map((p) => p.ifd);
      post({ kind: 'opened', count: pages.length });
      return;
    }
    const ifd = pages[data.index];
    if (!bytes || !ifd) throw new Error('No such page.');
    decodeImage(bytes, ifd, ifds);
    const rgba = UTIF.toRGBA8(ifd);
    // Let the decoded strips go before the next page.
    const width = Number(ifd.width) || 0;
    const height = Number(ifd.height) || 0;
    ifd.data = new Uint8Array(0);
    if (!width || rgba.length !== width * height * 4) throw new Error('This TIFF uses a format we can’t read.');
    post({ kind: 'page', index: data.index, width, height, rgba }, [rgba.buffer]);
  } catch (err) {
    post({ kind: 'error', message: err instanceof Error ? err.message : 'Could not read this TIFF.' });
  }
};
