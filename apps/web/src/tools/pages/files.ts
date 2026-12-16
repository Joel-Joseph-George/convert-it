import * as React from 'react';
import type { CustomPages } from './types';

/** Custom tool pages for this group, keyed by registry id (tools with customPage: true). */
export const PAGES: CustomPages = {
  'encrypt-file': React.lazy(() => import('@/tools/encrypt/EncryptFilePage')),
  'qr-scanner': React.lazy(() => import('@/tools/qr-scanner/QrScannerPage')),
  'password-generator': React.lazy(() => import('@/tools/password/PasswordGeneratorPage')),
  'word-to-powerpoint': React.lazy(() => import('@/tools/word-to-pptx/WordToPptxPage')),
};
