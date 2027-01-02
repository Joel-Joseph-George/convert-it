import { readFile } from 'node:fs/promises';
import { test, expect, devices, type Download, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** YouTube subtitles & chapters (#19) against a mocked backend. */

const VIDEO_URL = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

const INFO = {
  id: 'jNQXAC9IVRw',
  title: 'Me at the zoo',
  channel: 'jawed',
  durationSec: 19,
  durationFormatted: '00:19',
  thumbnailUrl: null,
  viewCount: null,
  tooLong: false,
  maxDurationMin: 60,
  videoFormats: [{ formatId: '18', height: 360, note: '360p', ext: 'mp4' }],
  audioFormats: [{ format: 'mp3', bitrates: [128, 192] }],
};

const CAPTIONS = {
  id: 'jNQXAC9IVRw',
  title: 'Me at the zoo',
  durationSec: 19,
  tracks: [
    { lang: 'de', name: 'German', auto: true },
    { lang: 'en-orig', name: 'English (Original)', auto: true },
    { lang: 'fr', name: 'French', auto: true },
  ],
  chapters: [
    { start: 0, end: 5, title: 'Intro' },
    { start: 5, end: 19, title: 'Elephants' },
  ],
};

const CUES = [
  { start: 1.2, end: 3.5, text: 'All right, so here we are' },
  { start: 3.5, end: 5, text: 'in front of the elephants' },
];

async function mockBackend(page: Page): Promise<{ subtitleBodies: unknown[]; captionCalls: () => number }> {
  const subtitleBodies: unknown[] = [];
  let captionCalls = 0;
  await page.route('**/api/health', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        version: 'test',
        uptimeSec: 1,
        ytdlpVersion: null,
        queue: { running: 0, queued: 0 },
      },
    }),
  );
  await page.route('**/api/limits', (route) =>
    route.fulfill({
      json: {
        maxUploadMB: 100,
        ytMaxDurationMin: 60,
        ytMaxFilesizeMB: 500,
        ytMaxHeight: 1080,
        accessCodeRequired: false,
        youtubeEnabled: true,
        concurrency: { heavy: 1, youtube: 1, light: 2 },
        maxQueueLength: 10,
      },
    }),
  );
  await page.route('**/api/youtube/info', (route) => route.fulfill({ json: INFO }));
  await page.route('**/api/youtube/captions', (route) => {
    captionCalls++;
    return route.fulfill({ json: CAPTIONS });
  });
  await page.route('**/api/youtube/subtitles', (route) => {
    const body = route.request().postDataJSON() as { lang: string; auto: boolean };
    subtitleBodies.push(body);
    if (body.lang === 'fr') {
      return route.fulfill({
        status: 404,
        json: { error: { code: 'NO_CAPTIONS', message: 'No captions in fr' } },
      });
    }
    return route.fulfill({ json: { id: INFO.id, lang: body.lang, auto: body.auto, cues: CUES } });
  });
  return { subtitleBodies, captionCalls: () => captionCalls };
}

async function loadVideo(page: Page): Promise<void> {
  await page.goto('/tools/youtube');
  await page.getByPlaceholder('Paste a YouTube link here').fill(VIDEO_URL);
  await page.getByPlaceholder('Paste a YouTube link here').press('Enter');
  await expect(page.getByRole('heading', { name: 'Me at the zoo' })).toBeVisible();
}

async function contents(download: Download): Promise<string> {
  return readFile(await download.path(), 'utf8');
}

async function clickAndDownload(page: Page, name: string | RegExp): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]);
  return download;
}

function subtitleTests(): void {
  test('saves the 360p file straight from Google', async ({ page, context }) => {
    await mockBackend(page);
    const url = 'https://rr1---sn-test.googlevideo.com/videoplayback?itag=18&title=Me%20at%20the%20zoo';
    await page.route('**/api/youtube/info', (route) =>
      route.fulfill({ json: { ...INFO, directDownload: { url, height: 360, ext: 'mp4' } } }),
    );
    let referrer: string | undefined = 'not requested';
    await context.route('https://*.googlevideo.com/**', (route) => {
      referrer = route.request().headers()['referer'];
      return route.fulfill({ contentType: 'text/plain', body: 'video file' });
    });
    await loadVideo(page);

    const link = page.getByRole('link', { name: 'Save the 360p MP4 straight from YouTube' });
    const [popup] = await Promise.all([context.waitForEvent('page'), link.click()]);
    await expect(popup.getByText('video file')).toBeVisible();
    expect(popup.url()).toBe(url);
    expect(referrer).toBeUndefined();
  });

  test('downloads subtitles and chapters as SRT, VTT and TXT', async ({ page }) => {
    const mock = await mockBackend(page);
    await loadVideo(page);

    const panel = page.getByTestId('youtube-subtitles');
    await expect(panel.getByRole('heading', { name: 'Subtitles & chapters' })).toBeVisible();
    // The caption list is only fetched when asked for.
    expect(mock.captionCalls()).toBe(0);
    await panel.getByRole('button', { name: 'Find subtitles' }).click();

    const language = panel.getByLabel('Language');
    await expect(language).toBeVisible();
    // The original-language auto track is the default; translations follow it.
    await expect(language.locator('option:checked')).toHaveText('English (auto-generated)');
    await expect(language.locator('option')).toHaveText([
      'English (auto-generated)',
      'French (auto-translated)',
      'German (auto-translated)',
    ]);
    await expect(panel.getByText('2 chapters')).toBeVisible();

    // SRT (the default format)
    await expect(panel.getByRole('button', { name: 'SRT', exact: true })).toHaveAttribute('aria-pressed', 'true');
    let download = await clickAndDownload(page, 'Download subtitles');
    expect(download.suggestedFilename()).toBe('Me at the zoo.en-orig.srt');
    expect(await contents(download)).toBe(
      '1\n00:00:01,200 --> 00:00:03,500\nAll right, so here we are\n\n' +
        '2\n00:00:03,500 --> 00:00:05,000\nin front of the elephants\n',
    );
    expect(mock.subtitleBodies).toEqual([{ url: VIDEO_URL, lang: 'en-orig', auto: true }]);

    // VTT
    await panel.getByRole('button', { name: 'VTT', exact: true }).click();
    download = await clickAndDownload(page, 'Download subtitles');
    expect(download.suggestedFilename()).toBe('Me at the zoo.en-orig.vtt');
    const vtt = await contents(download);
    expect(vtt.startsWith('WEBVTT\n\n00:00:01.200 --> 00:00:03.500\nAll right, so here we are\n')).toBe(true);

    // TXT in another language
    await language.selectOption({ label: 'German (auto-translated)' });
    await panel.getByRole('button', { name: 'TXT', exact: true }).click();
    download = await clickAndDownload(page, 'Download subtitles');
    expect(download.suggestedFilename()).toBe('Me at the zoo.de.txt');
    expect(await contents(download)).toBe('All right, so here we are in front of the elephants\n');
    // English was cached; only German was fetched again.
    expect(mock.subtitleBodies).toHaveLength(2);

    // Chapters
    download = await clickAndDownload(page, 'Download chapters (TXT)');
    expect(download.suggestedFilename()).toBe('Me at the zoo.chapters.txt');
    expect(await contents(download)).toBe('0:00 Intro\n0:05 Elephants\n');
    download = await clickAndDownload(page, 'Download chapters (SRT)');
    expect(await contents(download)).toContain('2\n00:00:05,000 --> 00:00:19,000\nElephants\n');
    expect(mock.captionCalls()).toBe(1);
  });

  test('shows a friendly message when a track has no captions', async ({ page }) => {
    await mockBackend(page);
    await loadVideo(page);
    const panel = page.getByTestId('youtube-subtitles');
    await panel.getByRole('button', { name: 'Find subtitles' }).click();
    await panel.getByLabel('Language').selectOption({ label: 'French (auto-translated)' });
    await panel.getByRole('button', { name: 'Download subtitles' }).click();
    await expect(panel.getByRole('alert')).toContainText('No subtitles available');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`subtitles panel is keyboard usable and has no serious accessibility issues (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('convertit_theme', t), theme);
      await mockBackend(page);
      await loadVideo(page);
      const panel = page.getByTestId('youtube-subtitles');
      await panel.getByRole('button', { name: 'Find subtitles' }).focus();
      await page.keyboard.press('Enter');
      await expect(panel.getByLabel('Language')).toBeVisible();
      const txt = panel.getByRole('button', { name: 'TXT', exact: true });
      await txt.focus();
      await page.keyboard.press('Enter');
      await expect(txt).toHaveAttribute('aria-pressed', 'true');
      // Let hover/colour transitions settle before checking contrast.
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);

      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const serious = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes
              .slice(0, 5)
              .map((n) => n.target.join(' '))
              .join('\n  ')}`,
        );
      expect(serious, serious.join('\n')).toEqual([]);
    });
  }
}

test.describe('desktop', () => {
  subtitleTests();
});

// defaultBrowserType can't be set inside a describe; the project already picks Chromium.
const { defaultBrowserType: _browser, ...pixel7 } = devices['Pixel 7'];
void _browser;

test.describe('Pixel 7', () => {
  test.use(pixel7);
  subtitleTests();
});
