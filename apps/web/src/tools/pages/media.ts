import * as React from 'react';
import type { CustomPages } from './types';

/** Custom tool pages for this group, keyed by registry id (tools with customPage: true). */
export const PAGES: CustomPages = {
  'trim-video': React.lazy(() => import('../media-trim/TrimVideoPage')),
  'trim-audio': React.lazy(() => import('../media-trim/TrimAudioPage')),
  'compress-video': React.lazy(() => import('../media-trim/CompressVideoPage')),
  'crop-rotate-video': React.lazy(() => import('../media-edit/CropRotateVideoPage')),
  'merge-audio': React.lazy(() => import('../media-edit/MergeAudioPage')),
  'merge-videos': React.lazy(() => import('../media-edit/MergeVideoPage')),
  'video-frames': React.lazy(() => import('../media-edit/FrameExtractorPage')),
  'screen-recorder': React.lazy(() => import('../media-edit/ScreenRecorderPage')),
  'voice-recorder': React.lazy(() => import('../media-edit/VoiceRecorderPage')),
  transcribe: React.lazy(() => import('../transcribe/TranscribePage')),
};
