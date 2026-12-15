import type { BrowserEngine } from '../types';

/** Engine loaders for this group, keyed by engine id. Each loads on first use. */
export const LOADERS: Record<string, () => Promise<BrowserEngine>> = {
  'media-trim': async () => (await import('../media/engines')).mediaTrimEngine,
  'media-compress': async () => (await import('../media/engines')).mediaCompressEngine,
  'media-edit': async () => (await import('../media/engines')).mediaEditEngine,
  'media-merge': async () => (await import('../media/engines')).mediaMergeEngine,
  'media-merge-video': async () => (await import('../media/engines')).mediaMergeVideoEngine,
  'media-subtitles': async () => (await import('../media/engines')).mediaSubtitlesEngine,
  'media-frames': async () => (await import('../media/engines')).pageOnlyEngine('media-frames'),
  'screen-recorder': async () => (await import('../media/engines')).pageOnlyEngine('screen-recorder'),
  'voice-recorder': async () => (await import('../media/engines')).pageOnlyEngine('voice-recorder'),
  'whisper-transcribe': async () => (await import('../media/engines')).pageOnlyEngine('whisper-transcribe'),
};
