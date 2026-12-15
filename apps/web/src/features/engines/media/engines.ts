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

/**
 * Remove Audio, Change Speed and Volume run on the converter page; the tool id
 * says which. Crop & Rotate shares the engine id but needs its own page (the
 * crop is drawn on the preview), so it gets the page-only message here.
 */
export const mediaEditEngine: BrowserEngine = {
  id: 'media-edit',
  async run(files, options, _targetFormat, ctx) {
    const edit = await import('./edit');
    const results: ConvertResult[] = [];
    for (const file of files) {
      switch (ctx.toolId) {
        case 'remove-audio':
          results.push(await edit.removeAudio(file, ctx));
          break;
        case 'change-speed':
          results.push(await edit.changeSpeed(file, { speed: num(options.speed, 1.5), keepPitch: options.keepPitch !== false }, ctx));
          break;
        case 'audio-volume':
          results.push(
            await edit.adjustVolume(
              file,
              { mode: options.mode === 'gain' ? 'gain' : 'normalise', gainDb: num(options.gainDb, 0), targetLufs: num(options.targetLufs, -16) },
              ctx
            )
          );
          break;
        case 'crop-rotate-video':
          throw new EngineError('INVALID_OPTIONS', 'Open this tool on its own page to use it.');
        default:
          throw new EngineError('INVALID_OPTIONS', `Unknown media edit "${ctx.toolId ?? ''}".`);
      }
    }
    return results;
  },
};

export const mediaMergeEngine: BrowserEngine = {
  id: 'media-merge',
  async run(files, options, targetFormat, ctx) {
    const { mergeAudio } = await import('./merge');
    const format = (['mp3', 'wav', 'm4a', 'ogg'].includes(targetFormat) ? targetFormat : 'mp3') as 'mp3' | 'wav' | 'm4a' | 'ogg';
    return [await mergeAudio(files, { crossfade: num(options.crossfade, 0), format }, ctx)];
  },
};

export const mediaMergeVideoEngine: BrowserEngine = {
  id: 'media-merge-video',
  async run(files, _options, targetFormat, ctx) {
    const { mergeVideos } = await import('./mergeVideo');
    return [await mergeVideos(files, { format: targetFormat === 'webm' ? 'webm' : 'mp4' }, ctx)];
  },
};

export const mediaSubtitlesEngine: BrowserEngine = {
  id: 'media-subtitles',
  async run(files, options, targetFormat, ctx) {
    const { addSubtitles } = await import('./subtitleMux');
    return [
      await addSubtitles(
        files,
        { format: targetFormat === 'mkv' ? 'mkv' : 'mp4', language: String(options.language ?? 'eng'), showByDefault: options.showByDefault !== false },
        ctx,
      ),
    ];
  },
};

/** Tools that only make sense on their own page (live capture, previews, a model download). */
export function pageOnlyEngine(id: string): BrowserEngine {
  return {
    id,
    run() {
      return Promise.reject(new EngineError('INVALID_OPTIONS', 'Open this tool on its own page to use it.'));
    },
  };
}
