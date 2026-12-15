import type { LucideIcon } from 'lucide-react';
import { AudioWaveform, Captions, ClosedCaption, Clapperboard, Crop, Film, Gauge, Layers, Mic, MonitorDot, Scissors, Shrink, Volume2, VolumeX } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'trim-video': Scissors,
  'compress-video': Shrink,
  'trim-audio': AudioWaveform,
  'crop-rotate-video': Crop,
  'remove-audio': VolumeX,
  'change-speed': Gauge,
  'audio-volume': Volume2,
  'merge-audio': Layers,
  'video-frames': Film,
  'screen-recorder': MonitorDot,
  'voice-recorder': Mic,
  transcribe: Captions,
  'merge-videos': Clapperboard,
  'add-subtitles': ClosedCaption,
};
