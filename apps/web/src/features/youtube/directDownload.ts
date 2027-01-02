import type { DirectDownload, YouTubeInfo } from './types';

/** The direct link, only if it really is an https address on Google's video servers. */
export function getDirectDownload(info: YouTubeInfo): DirectDownload | null {
  const direct = info.directDownload;
  if (!direct) return null;
  try {
    const url = new URL(direct.url);
    const trusted = url.protocol === 'https:' && url.hostname.endsWith('.googlevideo.com');
    return trusted ? direct : null;
  } catch {
    return null;
  }
}
