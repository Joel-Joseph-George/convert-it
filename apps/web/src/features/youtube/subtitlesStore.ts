import { create } from 'zustand';
import { errorToView, type AppError } from '../server/errorToView';
import {
  CAPTION_MIME,
  captionFilename,
  formatChapters,
  formatCues,
  type CaptionFormat,
  type Cue,
} from '../captions/format';
import { toAppError } from './youtubeStore';
import { defaultTrackKey, orderTracks, subtitlesApi, type CaptionsInfo, type TrackOption } from './subtitles';

export type SubtitlesStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CaptionFile {
  text: string;
  filename: string;
  mime: string;
}

/** What the panel shows for an error: NO_CAPTIONS gets its own friendly wording. */
export function subtitlesErrorView(error: AppError): { title: string; message: string } {
  if (error.code === 'NO_CAPTIONS') {
    return {
      title: 'No subtitles available',
      message: "This video doesn't have subtitles or auto-captions in that language.",
    };
  }
  const view = errorToView(error);
  return { title: view.title, message: view.message };
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

let listSeq = 0;
let listController: AbortController | null = null;

interface SubtitlesState {
  /** Video the caption list belongs to (its id from /info, or the URL). */
  videoKey: string | null;
  videoUrl: string | null;
  status: SubtitlesStatus;
  captions: CaptionsInfo | null;
  options: TrackOption[];
  selectedKey: string | null;
  format: CaptionFormat;
  /** A track's cues are being fetched. */
  downloading: boolean;
  /** Error for the caption list (status 'error') or the last subtitle download. */
  error: AppError | null;
  /** Fetched cues by track key, so a second download in another format is free. */
  cueCache: Record<string, Cue[]>;

  loadCaptions: (url: string, videoKey?: string) => Promise<void>;
  selectTrack: (key: string) => void;
  setFormat: (format: CaptionFormat) => void;
  /** Fetch the selected track and format it; null if superseded or failed (see `error`). */
  buildSubtitleFile: () => Promise<CaptionFile | null>;
  buildChaptersFile: (format: 'txt' | 'srt') => CaptionFile | null;
  reset: () => void;
}

const INITIAL = {
  videoKey: null,
  videoUrl: null,
  status: 'idle' as SubtitlesStatus,
  captions: null,
  options: [],
  selectedKey: null,
  format: 'srt' as CaptionFormat,
  downloading: false,
  error: null,
  cueCache: {},
};

export const useSubtitlesStore = create<SubtitlesState>((set, get) => ({
  ...INITIAL,

  loadCaptions: async (url, videoKey) => {
    const target = url.trim();
    if (!target) return;
    const seq = ++listSeq;
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    set({
      ...INITIAL,
      format: get().format,
      videoKey: videoKey ?? target,
      videoUrl: target,
      status: 'loading',
    });
    try {
      const captions = await subtitlesApi.listCaptions(target, controller.signal);
      if (seq !== listSeq) return;
      const options = orderTracks(captions.tracks);
      set({
        status: 'ready',
        captions,
        options,
        selectedKey: defaultTrackKey(options),
      });
    } catch (err: unknown) {
      if (seq !== listSeq || isAbortError(err)) return;
      set({
        status: 'error',
        error: toAppError(err, {
          code: 'CONVERSION_FAILED',
          message: "Couldn't load this video's subtitles. Please try again.",
        }),
      });
    }
  },

  selectTrack: (selectedKey) => set({ selectedKey, error: null }),

  setFormat: (format) => set({ format }),

  buildSubtitleFile: async () => {
    const { videoUrl, captions, options, selectedKey, cueCache } = get();
    const option = options.find((o) => o.key === selectedKey);
    if (!videoUrl || !captions || !option) return null;
    const seq = listSeq;

    let cues = cueCache[option.key];
    if (!cues) {
      set({ downloading: true, error: null });
      try {
        const res = await subtitlesApi.getSubtitles(videoUrl, option.track.lang, option.track.auto);
        if (seq !== listSeq) return null;
        cues = res.cues;
        if (cues.length === 0) {
          set({
            downloading: false,
            error: { code: 'NO_CAPTIONS', message: 'This track has no text.' },
          });
          return null;
        }
        set((s) => ({ downloading: false, cueCache: { ...s.cueCache, [option.key]: res.cues } }));
      } catch (err: unknown) {
        if (seq !== listSeq) return null;
        set({
          downloading: false,
          error: toAppError(err, {
            code: 'CONVERSION_FAILED',
            message: "Couldn't download these subtitles. Please try again.",
          }),
        });
        return null;
      }
    }
    set({ error: null });
    // Read the format now: it may have been changed while the track downloaded.
    const { format } = get();
    return {
      text: formatCues(cues, format),
      filename: captionFilename(captions.title, option.track.lang, format),
      mime: CAPTION_MIME[format],
    };
  },

  buildChaptersFile: (format) => {
    const { captions } = get();
    if (!captions || captions.chapters.length === 0) return null;
    return {
      text: formatChapters(captions.chapters, format),
      filename: captionFilename(captions.title, 'chapters', format),
      mime: CAPTION_MIME[format],
    };
  },

  reset: () => {
    listSeq++;
    listController?.abort();
    listController = null;
    set({ ...INITIAL });
  },
}));
