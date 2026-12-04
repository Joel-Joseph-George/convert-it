import * as React from 'react';
import type { CustomPages } from './types';

/** Custom tool pages for this group, keyed by registry id (tools with customPage: true). */
export const PAGES: CustomPages = {
  'trim-video': React.lazy(() => import('../media-trim/TrimVideoPage')),
  'trim-audio': React.lazy(() => import('../media-trim/TrimAudioPage')),
  'compress-video': React.lazy(() => import('../media-trim/CompressVideoPage')),
};
