// Records ConvertIt's demo clips, posters and promo videos from the running app.
//
//   npm run dev                       # in another terminal (or a preview: --base http://127.0.0.1:4173)
//   npm run promo                     # everything
//   npm run promo -- --only hero,text # some clips (names below); add `posters` for the posters
//                                     # (the promo videos need every clip, so only a full run makes them)
//
// Needs ffmpeg on the PATH (brew install ffmpeg). Writes to docs/media:
//   <clip>.gif           short loops for the README (800 px wide)
//   clips/<clip>.mp4     the same clips for the web and the portfolio (1280 × 720 or phone size)
//   poster-16x9.png      1920 × 1080
//   poster-9x16.png      1080 × 1920 (stories)
//   promo-16x9.mp4       title, a few clips, end card
//   promo-9x16.mp4       the phone clip framed for stories
// Re-run it before each release so the clips show the current UI.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand, CATEGORIES, render } from './share-images.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, '..');
const fixtures = path.join(web, 'e2e', 'fixtures');
const OUT = path.join(web, '..', '..', 'docs', 'media');
const CLIPS = path.join(OUT, 'clips');
const RAW = path.join(OUT, '.raw');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};
const BASE = (arg('base') ?? 'http://127.0.0.1:5173').replace(/\/+$/, '');
const ONLY = arg('only')?.split(',');

const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
const PHONE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

/** Dark theme, plus a visible pointer and click ripple (recorded video has no cursor). */
function setup() {
  localStorage.setItem('convertit_theme', 'dark');
  addEventListener('DOMContentLoaded', () => {
    const c = document.createElement('div');
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText =
      'position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-60px,-60px);transition:transform .08s linear';
    c.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l16 10-7 1.5L9.5 21z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => (c.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`), true);
    addEventListener(
      'mousedown',
      (e) => {
        const r = document.createElement('div');
        r.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;background:rgba(129,140,248,.45);z-index:2147483646;pointer-events:none;transition:transform .45s,opacity .45s`;
        document.documentElement.appendChild(r);
        requestAnimationFrame(() => {
          r.style.transform = 'scale(1.8)';
          r.style.opacity = '0';
        });
        setTimeout(() => r.remove(), 500);
      },
      true,
    );
  });
}

let pointer = { x: DESKTOP.width / 2, y: DESKTOP.height / 2 };

/** Glide the pointer to an element, pause, click. */
async function click(page, locator, { pause = 350 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Nothing to click: ${locator}`);
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(pointer.x, pointer.y);
  await page.mouse.move(to.x, to.y, { steps: 22 });
  pointer = to;
  await page.waitForTimeout(pause);
  await locator.click();
}

/** Scroll smoothly so `locator` sits in view, as a viewer would. */
async function reveal(page, locator) {
  await locator.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await page.waitForTimeout(900);
}

async function type(page, locator, text) {
  await click(page, locator);
  await locator.fill('');
  await page.keyboard.type(text, { delay: 28 });
}

/** A made-up landscape "photo" for the image demos. */
async function landscape(browser) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.setContent(`<body style="margin:0"><svg width="1200" height="800" viewBox="0 0 1200 800">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset=".55" stop-color="#c2410c"/><stop offset="1" stop-color="#fbbf24"/></linearGradient></defs>
    <rect width="1200" height="800" fill="url(#s)"/><circle cx="820" cy="470" r="90" fill="#fde68a" opacity=".95"/>
    <path d="M0 560 L180 420 L320 520 L470 380 L640 540 L800 430 L980 560 L1200 450 V800 H0Z" fill="#431407" opacity=".85"/>
    <path d="M0 650 L220 560 L420 640 L600 570 L820 660 L1000 590 L1200 650 V800 H0Z" fill="#1c1917"/></svg></body>`);
  const png = await page.screenshot({ type: 'png' });
  await page.close();
  return png;
}

const fixture = (name) => path.join(fixtures, name);

/** Each demo: where it starts, its size, and what it does. */
const FLOWS = {
  // Two PDFs dropped on the home page, merged and saved.
  hero: {
    start: '/',
    run: async (page) => {
      await page.waitForTimeout(900);
      await page.locator('input[type=file]').first().setInputFiles([fixture('handbook.pdf'), fixture('sample_table.pdf')]);
      await page.waitForTimeout(1100);
      await click(page, page.getByRole('button', { name: /Merge into one PDF/ }));
      await page.getByRole('button', { name: 'Save PDF' }).waitFor();
      await page.waitForTimeout(1600);
      await click(page, page.getByRole('button', { name: 'Reverse order' }));
      await page.waitForTimeout(1200);
      await click(page, page.getByRole('button', { name: 'Save PDF' }));
      await page.waitForTimeout(1500);
    },
  },
  // Sign a PDF: draw a signature, place it, add the date, save.
  sign: {
    start: '/tools/sign-pdf',
    run: async (page) => {
      await page.waitForTimeout(700);
      await page.locator('input[type=file]').first().setInputFiles(fixture('handbook.pdf'));
      await page.getByAltText('Page 1').waitFor();
      await page.waitForTimeout(900);
      const pad = page.getByLabel('Signature drawing area');
      await pad.scrollIntoViewIfNeeded();
      const box = await pad.boundingBox();
      if (!box) throw new Error('No signature pad');
      // A handwritten-looking stroke: slanted loops (a prolate cycloid), then a flourish underneath.
      const r = box.height * 0.16;
      const at = (t) => ({
        x: box.x + box.width * (0.14 + 0.66 * t) - r * 0.9 * Math.sin(t * 34) + r * 0.35 * Math.cos(t * 34),
        y: box.y + box.height * 0.5 - r * Math.cos(t * 34) + box.height * 0.06 * Math.sin(t * 5),
      });
      const draw = async (points) => {
        await page.mouse.move(points[0].x, points[0].y, { steps: 14 });
        await page.mouse.down();
        for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 2 });
        await page.mouse.up();
      };
      await page.mouse.move(pointer.x, pointer.y);
      await draw(Array.from({ length: 110 }, (_, i) => at(i / 109)));
      await draw(Array.from({ length: 30 }, (_, i) => {
        const t = i / 29;
        return { x: box.x + box.width * (0.18 + 0.68 * t), y: box.y + box.height * (0.8 - 0.05 * Math.sin(t * Math.PI)) };
      }));
      pointer = { x: box.x + box.width * 0.86, y: box.y + box.height * 0.8 };
      await page.waitForTimeout(600);
      await click(page, page.getByRole('button', { name: /^Place signature on page/ }));
      await page.waitForTimeout(900);
      await click(page, page.getByRole('button', { name: "Add today's date" }));
      await page.waitForTimeout(900);
      // Drag the date below the signature, as someone would.
      const stamp = page.getByRole('button', { name: /Placed item/ }).last();
      await reveal(page, stamp);
      const sb = await stamp.boundingBox();
      if (sb) {
        const from = { x: sb.x + sb.width / 2, y: sb.y + sb.height / 2 };
        await page.mouse.move(pointer.x, pointer.y);
        await page.mouse.move(from.x, from.y, { steps: 18 });
        await page.waitForTimeout(250);
        await page.mouse.down();
        await page.mouse.move(from.x, from.y + 55, { steps: 16 });
        await page.mouse.up();
        pointer = { x: from.x, y: from.y + 55 };
      }
      await page.waitForTimeout(800);
      await click(page, page.getByRole('button', { name: 'Save signed PDF' }));
      await page.waitForTimeout(1500);
    },
  },
  images: {
    start: '/tools/image-extender',
    run: async (page, { photo }) => {
      await page.waitForTimeout(700);
      await page.locator('input[type=file]').first().setInputFiles({ name: 'sunset.png', mimeType: 'image/png', buffer: photo });
      await page.waitForTimeout(1800);
      const size = page.getByLabel('Size', { exact: true });
      const story = (await size.locator('option').allTextContents()).find((t) => /story|9:16/i.test(t));
      if (story) {
        await click(page, size);
        await size.selectOption({ label: story });
      }
      await page.waitForTimeout(1500);
      const fill = page.getByLabel('Fill the space with', { exact: true });
      const options = await fill.locator('option').allTextContents();
      for (const label of options.slice(1, 3)) {
        await click(page, fill);
        await fill.selectOption({ label });
        await page.waitForTimeout(1400);
      }
    },
  },
  media: {
    start: '/tools/video-convert',
    run: async (page) => {
      await page.waitForTimeout(700);
      await page.locator('input[type=file]').first().setInputFiles(fixture('clip.avi'));
      await page.waitForTimeout(900);
      await click(page, page.getByRole('button', { name: 'MP4', exact: true }));
      await click(page, page.getByRole('button', { name: /^Convert/ }).first());
      const done = page.getByRole('button', { name: /^Download/ }).first();
      await done.waitFor({ timeout: 120_000 });
      await reveal(page, done);
      await page.waitForTimeout(1200);
    },
  },
  documents: {
    start: '/tools/word-to-pdf',
    run: async (page) => {
      await page.waitForTimeout(700);
      await page.locator('input[type=file]').first().setInputFiles(fixture('report.docx'));
      await page.waitForTimeout(900);
      await click(page, page.getByRole('button', { name: /^Convert/ }).first());
      await page.getByRole('button', { name: /^Download/ }).first().waitFor({ timeout: 120_000 });
      await page.waitForTimeout(1800);
    },
  },
  data: {
    start: '/tools/data-viewer',
    run: async (page) => {
      await page.waitForTimeout(700);
      await page.locator('input[type=file]').first().setInputFiles(fixture('sales.xlsx'));
      await page.waitForTimeout(2200);
      await page.mouse.wheel(0, 260);
      await page.waitForTimeout(1500);
    },
  },
  text: {
    start: '/tools/text-redactor',
    run: async (page) => {
      await page.waitForTimeout(700);
      await type(
        page,
        page.getByRole('textbox', { name: 'Text', exact: true }),
        'Hi team, call Priya on +44 7700 900123 or email priya.shah@example.com.\nCard 4111 1111 1111 1111 holds the deposit. Plan: https://example.com/plan',
      );
      await page.waitForTimeout(600);
      await reveal(page, page.getByRole('complementary', { name: 'Results' }));
      await page.waitForTimeout(2000);
    },
  },
  files: {
    start: '/tools/batch-rename',
    run: async (page) => {
      await page.waitForTimeout(700);
      const photos = ['IMG_2041.jpg', 'IMG_2042.jpg', 'IMG_2043.jpg', 'IMG_2044.jpg', 'IMG_2045.jpg'];
      await page.locator('input[type=file]').first().setInputFiles(photos.map((name) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(name) })));
      await page.waitForTimeout(1000);
      await type(page, page.getByRole('textbox', { name: /^New name/ }), 'lisbon-{n}');
      await page.waitForTimeout(600);
      await reveal(page, page.getByRole('region', { name: 'New names' }));
      await page.waitForTimeout(1800);
    },
  },
  utilities: {
    start: '/tools/barcode-generator',
    run: async (page) => {
      await page.waitForTimeout(700);
      await type(page, page.getByRole('textbox', { name: 'Text', exact: true }), 'CONVERT-IT-2026');
      await page.waitForTimeout(600);
      await reveal(page, page.getByRole('complementary', { name: 'Results' }));
      await page.waitForTimeout(1800);
    },
  },
  // The command palette: find any tool from the keyboard.
  palette: {
    start: '/',
    run: async (page) => {
      await page.waitForTimeout(1000);
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(500);
      await page.keyboard.type('remove backg', { delay: 70 });
      await page.waitForTimeout(900);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1800);
    },
  },
  phone: {
    start: '/',
    phone: true,
    run: async (page) => {
      await page.waitForTimeout(900);
      for (let i = 0; i < 5; i++) {
        await page.mouse.wheel(0, 220);
        await page.waitForTimeout(450);
      }
      await page.waitForTimeout(500);
      await page.goto(`${BASE}/tools/pdf-editor`);
      await page.waitForTimeout(800);
      await page.locator('input[type=file]').first().setInputFiles([fixture('handbook.pdf'), fixture('sample_table.pdf')]);
      await page.waitForTimeout(2600);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(1400);
    },
  },
};

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

const mb = (file) => `${(statSync(file).size / 1024 / 1024).toFixed(1)} MB`;

async function record(browser, name, flow, ctx) {
  const size = flow.phone ? PHONE : DESKTOP;
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    recordVideo: { dir: RAW, size },
    ...(flow.phone ? { isMobile: true, hasTouch: true, userAgent: PHONE_UA } : {}),
  });
  await context.addInitScript(setup);
  context.on('page', (p) => p.on('download', () => {}));
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(`${BASE}${flow.start}`);
  await page.locator('h1').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const start = (Date.now() - t0) / 1000;
  pointer = { x: size.width * 0.6, y: size.height * 0.6 };
  await flow.run(page, ctx);
  await page.waitForTimeout(600);
  const video = page.video();
  await context.close();
  const raw = await video.path();

  const mp4 = path.join(CLIPS, `${name}.mp4`);
  ffmpeg(['-ss', start.toFixed(2), '-i', raw, '-vf', 'fps=30', '-c:v', 'libx264', '-crf', '27', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4]);
  const gif = path.join(OUT, `${name}.gif`);
  const width = flow.phone ? 300 : 800;
  ffmpeg([
    '-i', mp4,
    '-vf', `fps=10,scale=${width}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    '-loop', '0', gif,
  ]);
  console.log(`${name}: ${path.relative(process.cwd(), mp4)} (${mb(mp4)}), ${path.relative(process.cwd(), gif)} (${mb(gif)})`);
  return mp4;
}

/** A browser window with a screenshot in it, for the posters. */
const windowFrame = (png, width) =>
  `<div style="width:${width}px;border-radius:14px;overflow:hidden;border:1px solid #292524;box-shadow:0 30px 80px rgba(0,0,0,.6);background:#1c1917">
    <div style="height:34px;display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid #292524">${['#ef4444', '#f59e0b', '#22c55e'].map((c) => `<span style="width:11px;height:11px;border-radius:50%;background:${c};opacity:.8"></span>`).join('')}
      <span style="margin-left:14px;flex:1;height:20px;border-radius:6px;background:#0c0a09;color:#78716c;font-size:12px;line-height:20px;padding-left:10px">convert-it.site</span></div>
    <img src="data:image/png;base64,${png.toString('base64')}" style="display:block;width:100%"></div>`;
const phoneFrame = (png, width) =>
  `<div style="width:${width}px;padding:${width * 0.035}px;border-radius:${width * 0.14}px;background:#1c1917;border:1px solid #44403c;box-shadow:0 30px 80px rgba(0,0,0,.65)">
    <img src="data:image/png;base64,${png.toString('base64')}" style="display:block;width:100%;border-radius:${width * 0.11}px"></div>`;

async function screenshots(browser) {
  const shot = async (url, viewport, phone) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'dark', ...(phone ? { isMobile: true, hasTouch: true, userAgent: PHONE_UA } : {}) });
    await context.addInitScript(() => localStorage.setItem('convertit_theme', 'dark'));
    const page = await context.newPage();
    await page.goto(`${BASE}${url}`);
    await page.locator('h1').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    // The posters sell what the app does, not a tool count (it changes with every new tool).
    await page.evaluate(() => {
      const count = /\d+ of \d+ tools never upload/;
      for (const el of document.querySelectorAll('p, span, div')) {
        // Only the innermost element holding the line, never a wrapper around the page.
        const own = count.test(el.textContent ?? '') && ![...el.children].some((c) => count.test(c.textContent ?? ''));
        if (own) el.style.visibility = 'hidden';
      }
    });
    await page.waitForTimeout(600);
    const png = await page.screenshot({ type: 'png' });
    await context.close();
    return png;
  };
  return {
    desktop: await shot('/', { width: 1280, height: 800 }),
    phone: await shot('/', PHONE, true),
  };
}

async function posters(browser) {
  const { desktop, phone } = await screenshots(browser);
  // No tool counts: they change with every new tool, and the point is what people can do.
  const chips = (size) =>
    `<div class="chips" style="font-size:${size}px">${CATEGORIES.map((label) => `<span class="chip">${label}</span>`).join('')}</div>`;
  const promise = ['No uploads', 'No ads', 'No sign-up', 'Installs as an app'].map((c) => `<span class="chip">${c}</span>`).join('');

  const wide = `<div class="frame"><div class="grid"></div>
    <div style="position:absolute;left:96px;top:96px;bottom:96px;width:760px;display:flex;flex-direction:column;justify-content:space-between">
      ${brand(34)}
      <div>
        <h1 style="font-size:80px">Every file tool<br>you need.<br><em>Right in your browser.</em></h1>
        <p class="sub" style="font-size:28px;margin-top:26px">Merge and sign PDFs, shrink photos, convert video and audio. Nothing is uploaded: your files never leave your device.</p>
        <div style="margin-top:34px">${chips(20)}</div>
      </div>
      <div><div class="url" style="font-size:38px;white-space:nowrap"><span class="dot"></span>convert-it.site</div><p class="sub" style="font-size:22px;margin-top:10px">Free · No uploads · No ads · No sign-up · Installs as an app</p></div>
    </div>
    <div style="position:absolute;left:930px;top:150px">${windowFrame(desktop, 880)}</div>
    <div style="position:absolute;left:1560px;top:400px">${phoneFrame(phone, 280)}</div>
  </div>`;

  const tall = `<div class="frame"><div class="grid"></div>
    <div style="position:absolute;inset:110px 80px 120px;display:flex;flex-direction:column;align-items:center;text-align:center">
      ${brand(40)}
      <h1 style="font-size:88px;margin-top:56px">All your file tools.<br><em>In your browser.</em></h1>
      <p class="sub" style="font-size:34px;margin-top:24px;max-width:880px">Edit PDFs, shrink photos, convert video, on your laptop or your phone. <em style="color:#e7e5e4;font-style:normal">Nothing is uploaded.</em></p>
      <!-- Laptop and phone together, like the 16:9 poster: it works on both. -->
      <div style="position:relative;width:940px;height:980px;margin-top:64px">
        <div style="position:absolute;left:0;top:0">${windowFrame(desktop, 880)}</div>
        <div style="position:absolute;right:0;top:340px">${phoneFrame(phone, 300)}</div>
      </div>
      <div style="margin-top:auto;display:flex;flex-direction:column;align-items:center;gap:26px">
        <div class="chips" style="font-size:24px;justify-content:center">${promise}</div>
        <div class="url" style="font-size:46px"><span class="dot"></span>convert-it.site</div>
      </div>
    </div>
  </div>`;

  await render(browser, wide, 1920, 1080, path.join(OUT, 'poster-16x9.png'));
  await render(browser, tall, 1080, 1920, path.join(OUT, 'poster-9x16.png'));
}

/** Title and end cards for the promo videos. */
async function cards(browser) {
  const title = (w, h, s) => `<div class="frame" style="display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${36 * s}px"><div class="grid"></div>
    ${brand(44 * s)}<h1 style="font-size:${80 * s}px;position:relative">Convert and edit files<br><em>right in your browser.</em></h1></div>`;
  const end = (w, h, s) => `<div class="frame" style="display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${30 * s}px"><div class="grid"></div>
    <h1 style="font-size:${70 * s}px;position:relative">Try it free.${s > 1 ? '<br>' : ' '}<em>Nothing to upload.</em></h1>
    <div class="url" style="font-size:${48 * s}px;position:relative"><span class="dot"></span>convert-it.site</div>
    <p class="sub" style="font-size:${26 * s}px;position:relative">No ads · No sign-up · Installs as an app</p></div>`;
  const out = {};
  for (const [key, w, h, s] of [['wide', 1280, 720, 1], ['tall', 1080, 1920, 1.25]]) {
    out[`${key}Title`] = path.join(RAW, `title-${key}.png`);
    out[`${key}End`] = path.join(RAW, `end-${key}.png`);
    await render(browser, title(w, h, s), w, h, out[`${key}Title`]);
    await render(browser, end(w, h, s), w, h, out[`${key}End`]);
  }
  // A story frame: brand on top, address at the bottom, the phone clip goes in the middle.
  out.tallFrame = path.join(RAW, 'frame-tall.png');
  await render(
    browser,
    `<div class="frame"><div class="grid"></div><div style="position:absolute;top:90px;left:0;right:0;display:flex;justify-content:center">${brand(44)}</div>
     <div style="position:absolute;bottom:100px;left:0;right:0;text-align:center"><div class="url" style="font-size:50px"><span class="dot"></span>convert-it.site</div></div></div>`,
    1080, 1920, out.tallFrame,
  );
  return out;
}

function promo(cardsOut, clips) {
  // 16:9: title, three desktop clips, end card, with short fades.
  const wide = [cardsOut.wideTitle, clips.hero, clips.images, clips.palette, cardsOut.wideEnd];
  const inputs = [];
  const parts = [];
  wide.forEach((file, i) => {
    const still = file.endsWith('.png');
    inputs.push(...(still ? ['-loop', '1', '-t', '2.6', '-i', file] : ['-i', file]));
    parts.push(`[${i}:v]scale=1280:720,fps=30,setsar=1,format=yuv420p,fade=t=in:d=0.3[v${i}]`);
  });
  const filter = `${parts.join(';')};${wide.map((_, i) => `[v${i}]`).join('')}concat=n=${wide.length}:v=1:a=0[out]`;
  const wideOut = path.join(OUT, 'promo-16x9.mp4');
  ffmpeg([...inputs, '-filter_complex', filter, '-map', '[out]', '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', wideOut]);

  // 9:16: title, the phone clip inside the story frame, end card.
  const tallOut = path.join(OUT, 'promo-9x16.mp4');
  ffmpeg([
    '-loop', '1', '-t', '2.6', '-i', cardsOut.tallTitle,
    '-loop', '1', '-i', cardsOut.tallFrame,
    '-i', clips.phone,
    '-loop', '1', '-t', '3', '-i', cardsOut.tallEnd,
    '-filter_complex',
    '[2:v]scale=-2:1520,fps=30,setsar=1[ph];[1:v][ph]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[mid];' +
      '[0:v]fps=30,setsar=1,format=yuv420p[t];[3:v]fps=30,setsar=1,format=yuv420p[e];[t][mid][e]concat=n=3:v=1:a=0[out]',
    '-map', '[out]', '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tallOut,
  ]);
  console.log(`promo: ${path.relative(process.cwd(), wideOut)} (${mb(wideOut)}), ${path.relative(process.cwd(), tallOut)} (${mb(tallOut)})`);
}

mkdirSync(CLIPS, { recursive: true });
mkdirSync(RAW, { recursive: true });
const browser = await chromium.launch();
try {
  const photo = await landscape(browser);
  const clips = {};
  for (const [name, flow] of Object.entries(FLOWS)) {
    if (ONLY && !ONLY.includes(name)) continue;
    clips[name] = await record(browser, name, flow, { photo });
  }
  if (!ONLY || ONLY.includes('posters')) {
    await posters(browser);
    if (!ONLY) promo(await cards(browser), clips);
  }
} finally {
  await browser.close();
  rmSync(RAW, { recursive: true, force: true });
}
