import type { InstantTool } from '../types';

/** Simple-tool loaders for this group, keyed by registry id. */
export const LOADERS: Record<string, () => Promise<InstantTool>> = {
  'create-zip': async () => (await import('../zipCreate')).zipCreate,
  'extract-zip': async () => (await import('../zipExtract')).zipExtract,
  'file-hash': async () => (await import('../fileHash')).fileHash,
  'qr-code': async () => (await import('../qrCode')).qrCode,
  base64: async () => (await import('../base64')).base64,
  'file-type': async () => (await import('../fileType')).fileType,
  'url-encode': async () => (await import('../urlTool')).urlTool,
  'jwt-decoder': async () => (await import('../jwtDecoder')).jwtDecoder,
  'timestamp-converter': async () => (await import('../timestamp')).timestamp,
  'batch-rename': async () => (await import('../batchRename')).batchRename,
  'barcode-generator': async () => (await import('../barcode')).barcode,
  'color-converter': async () => (await import('../colorConverter')).colorConverter,
};
