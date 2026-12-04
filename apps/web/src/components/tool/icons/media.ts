import type { LucideIcon } from 'lucide-react';
import { AudioWaveform, Scissors, Shrink } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'trim-video': Scissors,
  'compress-video': Shrink,
  'trim-audio': AudioWaveform,
};
