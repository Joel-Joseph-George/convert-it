import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  defaultTrackKey,
  orderTracks,
  subtitlesApi,
  trackLabel,
  type CaptionTrack,
} from '@/features/youtube/subtitles';
import { subtitlesErrorView, useSubtitlesStore } from '@/features/youtube/subtitlesStore';
import { useSettingsStore } from '@/features/settings/settingsStore';
import { API_BASE_URL } from '@/features/server/apiClient';

const URL_ = 'https://youtu.be/jNQXAC9IVRw';

const TRACKS: CaptionTrack[] = [
  { lang: 'de', name: 'German', auto: false },
  { lang: 'en', name: 'English', auto: false },
  { lang: 'af', name: 'Afrikaans', auto: true },
  { lang: 'en', name: 'English', auto: true },
  { lang: 'en-orig', name: 'English (Original)', auto: true },
  { lang: 'fr', name: 'French', auto: true },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  useSubtitlesStore.getState().reset();
  useSettingsStore.setState({ accessCode: '' });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('track ordering', () => {
  it('puts uploads first, then the -orig auto track, then translations by name', () => {
    const options = orderTracks(TRACKS);
    expect(options.map((o) => o.key)).toEqual(['sub:de', 'sub:en', 'auto:en-orig', 'auto:af', 'auto:en', 'auto:fr']);
    expect(options.map((o) => o.group)).toEqual([
      'uploaded',
      'uploaded',
      'original',
      'translated',
      'translated',
      'translated',
    ]);
  });

  it('labels the original auto track as auto-generated', () => {
    expect(trackLabel({ lang: 'en-orig', name: 'English (Original)', auto: true })).toBe('English (auto-generated)');
    expect(trackLabel({ lang: 'fr', name: 'French', auto: true })).toBe('French (auto-translated)');
    expect(trackLabel({ lang: 'de', name: 'German', auto: false })).toBe('German');
    expect(trackLabel({ lang: 'xx', name: '', auto: false })).toBe('xx');
    // Tracks without a name (or named by their code) get the language's name.
    expect(trackLabel({ lang: 'de', name: 'de', auto: true })).toBe('German (auto-translated)');
    expect(trackLabel({ lang: 'pt-BR', name: '', auto: false })).toBe('Brazilian Portuguese');
  });

  it('drops duplicate tracks', () => {
    expect(orderTracks([TRACKS[1], TRACKS[1]] as CaptionTrack[])).toHaveLength(1);
  });

  it("defaults to an upload in the visitor's language, then the video's own, then the first upload", () => {
    const options = orderTracks(TRACKS);
    expect(defaultTrackKey(options, ['de-AT', 'en'])).toBe('sub:de');
    expect(defaultTrackKey(options, ['en-US'])).toBe('sub:en');
    // No upload in the visitor's languages: the video's own language (from en-orig).
    expect(defaultTrackKey(options, ['ja'])).toBe('sub:en');
    expect(defaultTrackKey(orderTracks(TRACKS.filter((t) => t.lang !== 'en-orig')), ['ja'])).toBe('sub:de');
    expect(defaultTrackKey(orderTracks(TRACKS.filter((t) => t.auto)), ['ja'])).toBe('auto:en-orig');
    expect(defaultTrackKey(orderTracks([{ lang: 'fr', name: 'French', auto: true }]), [])).toBe('auto:fr');
    expect(defaultTrackKey([], ['en'])).toBeNull();
  });
});

describe('subtitles API', () => {
  it('posts the URL, language and auto flag with the access code', async () => {
    useSettingsStore.setState({ accessCode: 'code-123' });
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'x', title: 't', durationSec: 1, tracks: [], chapters: [] }));
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'x', lang: 'en-orig', auto: true, cues: [] }));

    await subtitlesApi.listCaptions(URL_);
    await subtitlesApi.getSubtitles(URL_, 'en-orig', true);

    const [listUrl, listInit] = fetchMock.mock.calls[0] ?? [];
    expect(listUrl).toBe(`${API_BASE_URL}/api/youtube/captions`);
    expect(listInit?.method).toBe('POST');
    expect(JSON.parse(listInit?.body as string)).toEqual({ url: URL_ });
    expect((listInit?.headers as Record<string, string>)['X-Access-Code']).toBe('code-123');

    const [subUrl, subInit] = fetchMock.mock.calls[1] ?? [];
    expect(subUrl).toBe(`${API_BASE_URL}/api/youtube/subtitles`);
    expect(JSON.parse(subInit?.body as string)).toEqual({ url: URL_, lang: 'en-orig', auto: true });
  });

  it('throws the error envelope and opens the access-code dialog on AUTH_REQUIRED', async () => {
    const prompt = vi.fn();
    useSettingsStore.setState({ promptAccessCode: prompt });
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { code: 'AUTH_REQUIRED', message: 'Code needed' } }, 401));
    await expect(subtitlesApi.listCaptions(URL_)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(prompt).toHaveBeenCalledOnce();
  });
});

describe('subtitles store', () => {
  const captions = {
    id: 'jNQXAC9IVRw',
    title: 'Me at the zoo',
    durationSec: 19,
    tracks: TRACKS.filter((t) => t.auto),
    chapters: [
      { start: 0, end: 5, title: 'Intro' },
      { start: 5, end: 19, title: 'Elephants' },
    ],
  };

  it('loads the caption list and picks the default track', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(captions));
    await useSubtitlesStore.getState().loadCaptions(URL_, 'jNQXAC9IVRw');
    const s = useSubtitlesStore.getState();
    expect(s.status).toBe('ready');
    expect(s.videoKey).toBe('jNQXAC9IVRw');
    expect(s.selectedKey).toBe('auto:en-orig');
  });

  it('builds SRT/VTT/TXT from fetched cues and only fetches a track once', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(captions));
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        id: 'jNQXAC9IVRw',
        lang: 'en-orig',
        auto: true,
        cues: [
          { start: 1.2, end: 3.5, text: 'All right, so here we are' },
          { start: 3.5, end: 5, text: 'in front of the elephants' },
        ],
      }),
    );
    const store = useSubtitlesStore.getState();
    await store.loadCaptions(URL_, 'jNQXAC9IVRw');

    const srt = await useSubtitlesStore.getState().buildSubtitleFile();
    expect(srt?.filename).toBe('Me at the zoo.en-orig.srt');
    expect(srt?.mime).toBe('application/x-subrip');
    expect(srt?.text).toContain('1\n00:00:01,200 --> 00:00:03,500\nAll right, so here we are\n');

    useSubtitlesStore.getState().setFormat('vtt');
    const vtt = await useSubtitlesStore.getState().buildSubtitleFile();
    expect(vtt?.text.startsWith('WEBVTT\n\n00:00:01.200 --> 00:00:03.500')).toBe(true);

    useSubtitlesStore.getState().setFormat('txt');
    const txt = await useSubtitlesStore.getState().buildSubtitleFile();
    expect(txt?.text).toBe('All right, so here we are in front of the elephants\n');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('builds the chapter list as TXT and SRT', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(captions));
    await useSubtitlesStore.getState().loadCaptions(URL_, 'jNQXAC9IVRw');
    const txt = useSubtitlesStore.getState().buildChaptersFile('txt');
    expect(txt).toEqual({
      text: '0:00 Intro\n0:05 Elephants\n',
      filename: 'Me at the zoo.chapters.txt',
      mime: 'text/plain',
    });
    expect(useSubtitlesStore.getState().buildChaptersFile('srt')?.text).toContain(
      '2\n00:00:05,000 --> 00:00:19,000\nElephants',
    );
  });

  it('maps NO_CAPTIONS to a friendly message', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(captions));
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { code: 'NO_CAPTIONS', message: 'No captions in en-orig' } }, 404),
    );
    await useSubtitlesStore.getState().loadCaptions(URL_, 'jNQXAC9IVRw');
    expect(await useSubtitlesStore.getState().buildSubtitleFile()).toBeNull();
    const s = useSubtitlesStore.getState();
    expect(s.error?.code).toBe('NO_CAPTIONS');
    expect(s.downloading).toBe(false);
    expect(s.error && subtitlesErrorView(s.error).title).toBe('No subtitles available');
  });

  it('turns a failed list request into an error state', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { code: 'VIDEO_UNAVAILABLE', message: 'Private video' } }, 404),
    );
    await useSubtitlesStore.getState().loadCaptions(URL_, 'id');
    const s = useSubtitlesStore.getState();
    expect(s.status).toBe('error');
    expect(s.error && subtitlesErrorView(s.error).title).toBe("This video can't be downloaded");
  });

  it('reports network failures as NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await useSubtitlesStore.getState().loadCaptions(URL_, 'id');
    expect(useSubtitlesStore.getState().error?.code).toBe('NETWORK_ERROR');
  });

  it('ignores a list response that arrives after a reset', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)));
    const pending = useSubtitlesStore.getState().loadCaptions(URL_, 'id');
    useSubtitlesStore.getState().reset();
    resolve(jsonResponse(captions));
    await pending;
    expect(useSubtitlesStore.getState().status).toBe('idle');
    expect(useSubtitlesStore.getState().captions).toBeNull();
  });
});
