import * as React from 'react';
import type { CustomPages } from './types';

/** Custom tool pages for this group, keyed by registry id (tools with customPage: true). */
export const PAGES: CustomPages = {
  'redact-image': React.lazy(() => import('@/tools/redact/RedactPage')),
  'image-compare': React.lazy(() => import('@/tools/image-compare/ImageComparePage')),
};
