import { API_BASE_URL, ApiClientError, getHeaders, promptOnAuthError } from '../server/apiClient';
import type { AppError } from '../server/errorToView';
import type { Chapter, Cue } from '../captions/format';

/** One caption track as `/api/youtube/captions` lists it. */
export interface CaptionTrack {
  lang: string;
  name: string;
  /** True for YouTube's automatic captions (and their machine translations). */
  auto: boolean;
}

export interface CaptionsInfo {
  id: string;
  title: string;
  durationSec: number;
  tracks: CaptionTrack[];
  chapters: Chapter[];
}

export interface SubtitlesResponse {
  id: string;
  lang: string;
  auto: boolean;
  cues: Cue[];
}

/** Where a track sits in the language list. */
export type TrackGroup = 'uploaded' | 'original' | 'translated';

export interface TrackOption {
  /** Unique key: the same language can be both an upload and an auto-caption. */
  key: string;
  track: CaptionTrack;
  group: TrackGroup;
  label: string;
}

export const TRACK_GROUP_LABELS: Record<TrackGroup, string> = {
  uploaded: 'Subtitles',
  original: 'Auto-generated',
  translated: 'Auto-translated',
};

export function trackKey(track: Pick<CaptionTrack, 'lang' | 'auto'>): string {
  return `${track.auto ? 'auto' : 'sub'}:${track.lang}`;
}

function groupOf(track: CaptionTrack): TrackGroup {
  if (!track.auto) return 'uploaded';
  return track.lang.endsWith('-orig') ? 'original' : 'translated';
}

/** "English (Original)" -> "English (auto-generated)"; translations say so too. */
export function trackLabel(track: CaptionTrack): string {
  const name = (track.name || track.lang).replace(/\s*\(original\)\s*$/i, '').trim() || track.lang;
  const group = groupOf(track);
  if (group === 'original') return `${name} (auto-generated)`;
  if (group === 'translated') return `${name} (auto-translated)`;
  return name;
}

const GROUP_ORDER: Record<TrackGroup, number> = { uploaded: 0, original: 1, translated: 2 };

/**
 * Uploaded subtitles first (server order), then the original-language
 * auto-captions, then the long list of machine translations by name.
 */
export function orderTracks(tracks: readonly CaptionTrack[]): TrackOption[] {
  const seen = new Set<string>();
  const options: (TrackOption & { index: number })[] = [];
  tracks.forEach((track, index) => {
    const key = trackKey(track);
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ key, track, group: groupOf(track), label: trackLabel(track), index });
  });
  options.sort((a, b) => {
    const byGroup = GROUP_ORDER[a.group] - GROUP_ORDER[b.group];
    if (byGroup !== 0) return byGroup;
    if (a.group === 'translated') return a.label.localeCompare(b.label);
    return a.index - b.index;
  });
  return options.map(({ key, track, group, label }) => ({ key, track, group, label }));
}

/** First uploaded subtitle track, else the original-language auto track, else whatever comes first. */
export function defaultTrackKey(options: readonly TrackOption[]): string | null {
  const pick =
    options.find((o) => o.group === 'uploaded') ??
    options.find((o) => o.group === 'original') ??
    options[0];
  return pick ? pick.key : null;
}

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: getHeaders('application/json'),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    let payload: { error?: AppError } = {};
    try {
      payload = (await res.json()) as { error?: AppError };
    } catch {
      // Body not JSON
    }
    const appErr: AppError = payload.error ?? {
      code: res.status === 404 ? 'NO_CAPTIONS' : 'CONVERSION_FAILED',
      message: res.statusText || 'Request failed',
      retryable: res.status >= 500,
    };
    promptOnAuthError(appErr);
    throw new ApiClientError(appErr);
  }
  return (await res.json()) as T;
}

export const subtitlesApi = {
  listCaptions(url: string, signal?: AbortSignal): Promise<CaptionsInfo> {
    return postJson<CaptionsInfo>('/api/youtube/captions', { url }, signal);
  },
  getSubtitles(
    url: string,
    lang: string,
    auto: boolean,
    signal?: AbortSignal,
  ): Promise<SubtitlesResponse> {
    return postJson<SubtitlesResponse>('/api/youtube/subtitles', { url, lang, auto }, signal);
  },
};

/** Save text the browser made as a file. */
export function downloadText(text: string, filename: string, mime: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
