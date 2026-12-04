import type { InstantTool } from '../types';

/** Simple-tool loaders for this group, keyed by registry id. */
export const LOADERS: Record<string, () => Promise<InstantTool>> = {
  'create-zip': async () => (await import('../zipCreate')).zipCreate,
  'extract-zip': async () => (await import('../zipExtract')).zipExtract,
  'file-hash': async () => (await import('../fileHash')).fileHash,
  'qr-code': async () => (await import('../qrCode')).qrCode,
  base64: async () => (await import('../base64')).base64,
};
