import { BrowserEngine, ConvertResult, EngineError } from '../types';
import { compressVideo, type CompressOptions } from './compress';
import { trimAudio, trimVideo, type AudioTrimOptions } from './trim';
import type { QualityPreset } from './mediaMath';

/**
 * Engine wrappers so Trim and Compress have registered engine ids like the
 * other browser tools. Their pages call trim.ts and compress.ts directly.
 */

const num = (v: unknown, fallback: number): number => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export const mediaTrimEngine: BrowserEngine = {
  id: 'media-trim',
  async run(files, options, targetFormat, ctx) {
    const results: ConvertResult[] = [];
    for (const file of files) {
      const start = num(options.start, 0);
      const end = num(options.end, NaN);
      if (!Number.isFinite(end)) throw new EngineError('INVALID_OPTIONS', 'Choose where the trim ends.');
      if (targetFormat === 'video') {
        results.push(await trimVideo(file, { start, end, exact: Boolean(options.exact) }, ctx));
      } else {
        results.push(
          await trimAudio(
            file,
            {
              start,
              end,
              fadeIn: num(options.fadeIn, 0),
              fadeOut: num(options.fadeOut, 0),
              format: (targetFormat || 'same') as AudioTrimOptions['format'],
            },
            ctx
          )
        );
      }
    }
    return results;
  },
};

export const mediaCompressEngine: BrowserEngine = {
  id: 'media-compress',
  async run(files, options, _targetFormat, ctx) {
    const opts: CompressOptions = {
      mode: options.mode === 'quality' ? 'quality' : 'size',
      targetMB: num(options.targetMB, 25),
      preset: (['high', 'medium', 'small'].includes(String(options.preset)) ? options.preset : 'medium') as QualityPreset,
      maxResolution: options.maxResolution && options.maxResolution !== 'original' ? num(options.maxResolution, 0) || null : null,
      dropAudio: Boolean(options.dropAudio),
    };
    const results: ConvertResult[] = [];
    for (const file of files) {
      const { filename, blob, mime, sizeBytes } = await compressVideo(file, opts, ctx);
      results.push({ filename, blob, mime, sizeBytes });
    }
    return results;
  },
};
