import * as React from 'react';
import type { CustomPages } from './types';

/** Custom tool pages for this group, keyed by registry id (tools with customPage: true). */
export const PAGES: CustomPages = {
  'fill-pdf-form': React.lazy(() => import('@/tools/pdf-tools/FillFormPage')),
  'crop-pdf': React.lazy(() => import('@/tools/pdf-tools/CropPdfPage')),
  'redact-pdf': React.lazy(() => import('@/tools/pdf-tools/RedactPdfPage')),
  'compare-pdf': React.lazy(() => import('@/tools/pdf-tools/ComparePdfPage')),
  'pdf-viewer': React.lazy(() => import('@/tools/pdf-tools/PdfViewerPage')),
  'annotate-pdf': React.lazy(() => import('@/tools/pdf-tools/AnnotatePdfPage')),
  'scan-to-pdf': React.lazy(() => import('@/tools/pdf-tools/ScanToPdfPage')),
};
