import * as React from 'react';
import type { CustomPages } from './types';

/** Custom tool pages for this group, keyed by registry id (tools with customPage: true). */
export const PAGES: CustomPages = {
  'data-viewer': React.lazy(() => import('@/tools/data-viewer/DataViewerPage')),
  'markdown-editor': React.lazy(() => import('@/tools/markdown-editor/MarkdownEditorPage')),
};
