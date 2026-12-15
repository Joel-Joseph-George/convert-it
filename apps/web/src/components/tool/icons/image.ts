import type { LucideIcon } from 'lucide-react';
import {
  AppWindow,
  Aperture,
  Clapperboard,
  EyeOff,
  FileCode2,
  GitCompare,
  Grid3x3,
  ImageMinus,
  Palette,
  Ratio,
  Rows2,
  Shapes,
  Signature,
  SquareRoundCorner,
  Stamp,
  Brackets,
} from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'exif-viewer': Aperture,
  'redact-image': EyeOff,
  'image-watermark': Stamp,
  'favicon-generator': AppWindow,
  'image-to-ico': Shapes,
  'signature-extractor': Signature,
  'remove-solid-background': ImageMinus,
  'stitch-images': Rows2,
  'split-image': Grid3x3,
  'image-border': SquareRoundCorner,
  'gif-maker': Clapperboard,
  'image-compare': GitCompare,
  'image-palette': Palette,
  'image-to-base64': Brackets,
  'svg-optimizer': FileCode2,
  'social-image-resizer': Ratio,
};
