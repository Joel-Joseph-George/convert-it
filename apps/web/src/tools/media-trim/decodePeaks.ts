import { computePeaks } from '@/features/engines/media/mediaMath';

/** How many peak values are kept; the canvas draws one bar per few of them. */
export const PEAK_COUNT = 2000;

/** Decode a file with the Web Audio API and reduce it to peaks for drawing. */
export async function decodePeaks(file: File): Promise<{ peaks: Float32Array; duration: number }> {
  const Ctx: typeof AudioContext | undefined =
    globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) throw new Error('This browser cannot decode audio.');
  const ctx = new Ctx();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    return { peaks: computePeaks(channels, PEAK_COUNT), duration: buffer.duration };
  } finally {
    void ctx.close();
  }
}
