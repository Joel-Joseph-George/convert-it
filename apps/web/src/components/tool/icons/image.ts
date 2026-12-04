import type { LucideIcon } from 'lucide-react';
import { AppWindow, Aperture, EyeOff, Shapes, Signature, Stamp } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'exif-viewer': Aperture,
  'redact-image': EyeOff,
  'image-watermark': Stamp,
  'favicon-generator': AppWindow,
  'image-to-ico': Shapes,
  'signature-extractor': Signature,
};
