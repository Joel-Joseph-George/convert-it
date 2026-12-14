import type { InstantTool } from '../types';

/** Simple-tool loaders for this group, keyed by registry id. */
export const LOADERS: Record<string, () => Promise<InstantTool>> = {
  'exif-viewer': async () => (await import('../exifViewer')).exifViewer,
  'image-palette': async () => (await import('../imagePalette')).imagePalette,
  'image-to-base64': async () => (await import('../imageToBase64')).imageToBase64,
  'svg-optimizer': async () => (await import('../svgOptimizer')).svgOptimizer,
};
