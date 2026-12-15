import { EngineError } from '../types';
import { decodeGif } from './gifDecode';

/**
 * Turn an animated GIF into a near-lossless video (MP4, or WebM where the
 * browser has no H.264 encoder), so the video tools can seek through it.
 * Frame times follow the GIF's own delays.
 */
export async function gifToVideo(file: File, signal?: AbortSignal): Promise<File> {
  const gif = decodeGif(new Uint8Array(await file.arrayBuffer()));
  const mb = await import('mediabunny');
  // H.264 needs even sizes; stretching by at most one pixel is invisible.
  const width = gif.width + (gif.width % 2);
  const height = gif.height + (gif.height % 2);
  const codec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8'], { width, height });
  if (!codec) {
    throw new EngineError('UNSUPPORTED_FILE_TYPE', "This browser can't open GIFs here. Try Chrome, Edge or Safari.");
  }
  const mp4 = codec === 'avc';
  const output = new mb.Output({
    format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
    target: new mb.BufferTarget(),
  });

  const frame = document.createElement('canvas');
  frame.width = gif.width;
  frame.height = gif.height;
  const frameCtx = frame.getContext('2d');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!frameCtx || !ctx) throw new EngineError('CONVERSION_FAILED', 'Could not draw the GIF.');

  const source = new mb.CanvasSource(canvas, { codec, bitrate: mb.QUALITY_VERY_HIGH, keyFrameInterval: 1 });
  output.addVideoTrack(source);
  await output.start();
  let time = 0;
  for (const f of gif.frames) {
    if (signal?.aborted) {
      await output.cancel();
      throw new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
    }
    frameCtx.putImageData(new ImageData(f.rgba as Uint8ClampedArray<ArrayBuffer>, gif.width, gif.height), 0, 0);
    // Transparent parts show white, as on most pages.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(frame, 0, 0, width, height);
    await source.add(time, f.delay);
    time += f.delay;
  }
  source.close();
  await output.finalize();
  const buffer = output.target.buffer;
  if (!buffer) throw new EngineError('CONVERSION_FAILED', 'Could not read the GIF.');
  const name = `${file.name.replace(/\.gif$/i, '')}.${mp4 ? 'mp4' : 'webm'}`;
  return new File([buffer], name, { type: mp4 ? 'video/mp4' : 'video/webm' });
}
