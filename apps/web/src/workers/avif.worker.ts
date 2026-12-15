/// <reference lib="webworker" />

/**
 * AVIF encoding and decoding with @jsquash/avif (libavif), off the main
 * thread: encoding a photo takes seconds and would freeze the page. No browser
 * can save AVIF from a canvas yet, and some older ones can't open it.
 */

export type AvifRequest =
  | { id: number; op: 'encode'; width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer>; quality: number }
  | { id: number; op: 'decode'; bytes: ArrayBuffer };
export type AvifReply =
  | { id: number; bytes: ArrayBuffer }
  | { id: number; width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> }
  | { id: number; error: string };

self.onmessage = async ({ data }: MessageEvent<AvifRequest>) => {
  try {
    if (data.op === 'encode') {
      const { default: encode } = await import('@jsquash/avif/encode');
      const image = new ImageData(new Uint8ClampedArray(data.rgba), data.width, data.height);
      // Speed 8 of 10: a little bigger than the default 6, several times faster.
      const bytes = await encode(image, { quality: data.quality, speed: 8 });
      self.postMessage({ id: data.id, bytes } satisfies AvifReply, [bytes]);
    } else {
      const { default: decode } = await import('@jsquash/avif/decode');
      const image = await decode(data.bytes);
      if (!image) throw new Error('Not an AVIF image.');
      self.postMessage(
        { id: data.id, width: image.width, height: image.height, rgba: image.data } satisfies AvifReply,
        [image.data.buffer],
      );
    }
  } catch (err) {
    self.postMessage({ id: data.id, error: err instanceof Error ? err.message : String(err) } satisfies AvifReply);
  }
};
