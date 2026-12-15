import { describe, expect, it } from 'vitest';
import { gzipSync, strToU8, zipSync } from 'fflate';
import { languageCode, parseSubtitles, shiftCues, toSrt, toVtt } from '@/features/engines/media/subtitles';
import { pickFiles, subtitleArgs } from '@/features/engines/media/subtitleMux';
import { concatFilter } from '@/features/engines/media/mergeVideo';
import { findAll, findMany, luhn } from '@/tools/instant/textPatterns';
import { mask, redact } from '@/tools/instant/textRedactor';
import { extract, textExtract } from '@/tools/instant/textExtract';
import { renameAll, safeFileName } from '@/tools/instant/batchRename';
import { contrastRatio, formats, parseColor, toHex } from '@/tools/instant/colorMath';
import { colorConverter, wcag } from '@/tools/instant/colorConverter';
import { gunzippedName, gunzipLimited, isTar, readTar } from '@/tools/instant/tarExtract';
import { openArchive } from '@/tools/instant/zipExtract';
import { subtitleConverter } from '@/tools/instant/subtitleConverter';
import { getToolById } from '@/features/registry/tools';

/** P3 media, data and utilities (#94). */

const SRT = `1
00:00:01,000 --> 00:00:02,500
Hello <i>there</i>

2
00:00:03,000 --> 00:00:04,000
Line one
Line two
`;

describe('subtitles', () => {
  it('reads SRT and writes VTT and back', () => {
    const cues = parseSubtitles(SRT);
    expect(cues).toEqual([
      { start: 1000, end: 2500, text: 'Hello <i>there</i>' },
      { start: 3000, end: 4000, text: 'Line one\nLine two' },
    ]);
    const vtt = toVtt(cues);
    expect(vtt.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n')).toBe(true);
    expect(parseSubtitles(vtt)).toEqual(cues);
    expect(toSrt(parseSubtitles(vtt))).toBe(SRT);
  });

  it('reads VTT with a BOM, CRLF, cue ids, settings, NOTE blocks and short timings', () => {
    const vtt = '﻿WEBVTT\r\n\r\nNOTE a comment\r\n\r\nintro\r\n00:01.200 --> 00:02.000 align:start position:10%\r\nHi\r\n';
    expect(parseSubtitles(vtt)).toEqual([{ start: 1200, end: 2000, text: 'Hi' }]);
  });

  it('shifts and drops cues pushed before zero; escapes arrows in text', () => {
    const cues = parseSubtitles(SRT);
    expect(shiftCues(cues, -2600).map((c) => [c.start, c.end])).toEqual([[400, 1400]]);
    expect(toSrt([{ start: 0, end: 1000, text: 'a --> b\n\nc' }])).toBe('1\n00:00:00,000 --> 00:00:01,000\na -> b\nc\n');
  });

  it('drops VTT voice and class tags in SRT, keeps italics', () => {
    expect(toSrt([{ start: 0, end: 1000, text: '<v Bob><c.loud>Hi</c> <i>there</i></v>' }])).toContain('\nHi <i>there</i>\n');
  });

  it('language codes', () => {
    expect(languageCode('en')).toBe('eng');
    expect(languageCode('MAL')).toBe('mal');
    expect(languageCode('x; rm')).toBe('und');
  });

  it('SRT ⇄ VTT tool: converts, shifts and explains empty input', async () => {
    const out = await subtitleConverter.run({ text: SRT, fileName: 'film.srt' }, { to: 'vtt', shift: 1 });
    const text = out.find((o) => o.kind === 'text');
    expect(text?.kind === 'text' && text.filename).toBe('film.vtt');
    expect(text?.kind === 'text' && text.text).toContain('00:00:02.000 --> 00:00:03.500');
    const bad = await subtitleConverter.run({ text: 'no timings' }, {});
    expect(bad[0]?.kind === 'message' && bad[0].tone).toBe('error');
  });
});

describe('add subtitles', () => {
  const file = (name: string) => new File(['x'], name);
  it('needs one video and one subtitle file', () => {
    expect(pickFiles([file('a.srt'), file('b.mp4')]).video.name).toBe('b.mp4');
    expect(() => pickFiles([file('a.mp4'), file('b.mp4')])).toThrow(/one video/);
    expect(() => pickFiles([file('a.srt')])).toThrow(/one video/);
  });
  it('copies streams and writes mov_text for MP4, srt for MKV', () => {
    const mp4 = subtitleArgs('v.mp4', 's.srt', 'o.mp4', { format: 'mp4', language: 'eng', showByDefault: true });
    expect(mp4.join(' ')).toContain('-c copy -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 default -movflags +faststart');
    const mkv = subtitleArgs('v.webm', 's.srt', 'o.mkv', { format: 'mkv', language: 'bad value', showByDefault: false });
    expect(mkv.join(' ')).toContain('-c:s srt -metadata:s:s:0 language=und -disposition:s:0 0');
  });
});

describe('merge videos', () => {
  it('scales and pads to an even size, adds silence where a clip has no sound', () => {
    const f = concatFilter([{ hasAudio: true, duration: 2 }, { hasAudio: false, duration: 1.5 }], 641, 361);
    expect(f).toContain('[0:v:0]scale=642:362:force_original_aspect_ratio=decrease,pad=642:362');
    expect(f).toContain('anullsrc=r=48000:cl=stereo,atrim=duration=1.500[a1]');
    expect(f.endsWith('[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]')).toBe(true);
  });
});

describe('text patterns, redactor and extractor', () => {
  const text = 'Mail ada@example.com or ADA@example.com, call +44 20 7946 0958. Card 4111 1111 1111 1111, order 1234 5678 9012 3456. See https://example.com/a?b=1. Server 10.0.0.1 on 2024-01-31.';

  it('Luhn', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('1234567890123456')).toBe(false);
  });

  it('finds each kind, cards only when they pass Luhn, dates are not phones', () => {
    expect(findAll(text, 'email').map((m) => m.value)).toEqual(['ada@example.com', 'ADA@example.com']);
    expect(findAll(text, 'card').map((m) => m.value)).toEqual(['4111 1111 1111 1111']);
    expect(findAll(text, 'url').map((m) => m.value)).toEqual(['https://example.com/a?b=1']);
    expect(findAll(text, 'ip').map((m) => m.value)).toEqual(['10.0.0.1']);
    const phones = findMany(text, ['card', 'phone']).filter((m) => m.kind === 'phone').map((m) => m.value);
    expect(phones).toContain('+44 20 7946 0958');
    expect(phones).not.toContain('2024-01-31');
  });

  it('lists on separate lines, dotted dates and ranges are not phones or negatives', () => {
    expect(findAll('2023\n2024\n31.01.2024', 'phone')).toEqual([]);
    expect(extract('pages 10-20, temp -5', 'number', false)).toEqual(['10', '20', '-5']);
  });

  it('is fast on long runs that almost match', () => {
    const t0 = performance.now();
    findMany(`${'a'.repeat(200_000)} ${'1 '.repeat(100_000)}`, ['email', 'card', 'phone', 'url', 'ip']);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it('masks in three styles', () => {
    expect(mask({ kind: 'email', value: 'ada@example.com' }, 'partial')).toBe('a**@example.com');
    expect(mask({ kind: 'card', value: '4111 1111 1111 1111' }, 'partial')).toBe('•••• •••• •••• 1111');
    expect(mask({ kind: 'phone', value: '+44 20' }, 'label')).toBe('[PHONE]');
    expect(mask({ kind: 'email', value: 'a@b.co' }, 'block')).toBe('██████');
  });

  it('redacts the chosen kinds and words, counting each', () => {
    const { text: out, counts } = redact(text, { style: 'label', email: true, phone: true, card: true, url: false, ip: false, words: 'Server, order' });
    expect(out).toContain('Mail [EMAIL] or [EMAIL], call [PHONE]. Card [CARD], [REDACTED] 1234 5678 9012 3456.');
    expect(out).toContain('https://example.com/a?b=1');
    expect(counts.get('email')).toBe(2);
    expect(counts.get('word')).toBe(2);
  });

  it('extracts unique values; numbers get stats', async () => {
    expect(extract(text, 'email', true)).toEqual(['ada@example.com']);
    expect(extract(text, 'email', false)).toHaveLength(2);
    const out = await textExtract.run({ text: 'Total 1,200.50 and -3 and 2' }, { what: 'number', unique: true });
    const stats = out.find((o) => o.kind === 'stats');
    expect(stats?.kind === 'stats' && stats.items.find((i) => i.label === 'Sum')?.value).toBe((1199.5).toLocaleString(undefined, { maximumFractionDigits: 6 }));
  });
});

describe('batch rename', () => {
  const files = [
    { name: 'IMG_001.JPG', lastModified: Date.UTC(2024, 0, 2, 12) },
    { name: 'IMG_002.JPG', lastModified: Date.UTC(2024, 0, 3, 12) },
    { name: 'notes', lastModified: 0 },
  ];
  it('patterns, numbering, find and replace, case and unique names', () => {
    expect(renameAll(files, { pattern: 'trip-{n}', digits: 3, start: 9 })).toEqual(['trip-009.JPG', 'trip-010.JPG', 'trip-011']);
    expect(renameAll(files, { pattern: '{name}', find: 'IMG_', replace: 'photo ', caseChange: 'lower' })).toEqual(['photo 001.jpg', 'photo 002.jpg', 'notes']);
    expect(renameAll(files, { pattern: 'x.{ext}' })).toEqual(['x.JPG', 'x (1).JPG', 'x']);
    expect(renameAll(files.slice(0, 1), { pattern: '{date}', today: new Date(2025, 4, 6) })).toEqual(['2025-05-06.JPG']);
  });
  it('makes names safe', () => {
    expect(safeFileName('../a/b:c?.txt')).toBe('_a_b_c_.txt');
    expect(safeFileName('  ..  ')).toBe('file');
    expect(safeFileName('.env')).toBe('.env');
  });
});

describe('colours', () => {
  it('parses hex, rgb, hsl, oklch and names', () => {
    expect(toHex(parseColor('#abc') ?? { r: 0, g: 0, b: 0, a: 0 })).toBe('#aabbcc');
    expect(parseColor('rgb(37 99 235)')).toEqual({ r: 37, g: 99, b: 235, a: 1 });
    expect(parseColor('rgba(255, 0, 0, 50%)')?.a).toBe(0.5);
    expect(toHex(parseColor('hsl(0 100% 50%)') ?? { r: 0, g: 0, b: 0, a: 0 })).toBe('#ff0000');
    expect(toHex(parseColor('oklch(62.8% 0.2577 29.23)') ?? { r: 0, g: 0, b: 0, a: 0 })).toBe('#ff0000');
    expect(parseColor('tomato', () => '#ff6347')).toEqual({ r: 255, g: 99, b: 71, a: 1 });
    expect(parseColor('not a colour')).toBeNull();
  });
  it('formats round-trip and contrast matches WCAG', () => {
    const blue = parseColor('#2563eb');
    if (!blue) throw new Error('parse');
    const f = Object.fromEntries(formats(blue));
    expect(f.HSL).toBe('hsl(221 83% 53%)');
    expect(toHex(parseColor(f.OKLCH ?? '') ?? { r: 0, g: 0, b: 0, a: 0 })).toBe('#2563eb');
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const black = { r: 0, g: 0, b: 0, a: 1 };
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(wcag(4.499)).toMatchObject({ aaNormal: false, aaLarge: true });
    expect(wcag(contrastRatio(blue, white))).toMatchObject({ aaNormal: true, aaaNormal: false });
  });
  it('the tool shows values and a contrast check', async () => {
    const out = await colorConverter.run({ text: '' }, { color: '#000', against: '#fff' });
    expect(out.map((o) => o.kind)).toEqual(['color', 'color', 'stats']);
    const bad = await colorConverter.run({ text: '' }, { color: 'nope', against: '#fff' });
    expect(bad[0]?.kind).toBe('message');
  });
});

describe('archives', () => {
  function tar(files: { name: string; data: string; type?: string }[]): Uint8Array {
    const blocks: Uint8Array[] = [];
    for (const f of files) {
      const h = new Uint8Array(512);
      const data = strToU8(f.data);
      h.set(strToU8(f.name.slice(0, 100)), 0);
      h.set(strToU8('0000644\0'), 100);
      h.set(strToU8(`${data.length.toString(8).padStart(11, '0')}\0`), 124);
      h.set(strToU8(`${(1700000000).toString(8)}\0`), 136);
      h[156] = (f.type ?? '0').charCodeAt(0);
      h.set(strToU8('ustar\0' + '00'), 257);
      h.set(strToU8('        '), 148);
      const sum = h.reduce((a, b) => a + b, 0);
      h.set(strToU8(`${sum.toString(8).padStart(6, '0')}\0 `), 148);
      blocks.push(h, data, new Uint8Array((512 - (data.length % 512)) % 512));
    }
    blocks.push(new Uint8Array(1024));
    const out = new Uint8Array(blocks.reduce((s, b) => s + b.length, 0));
    let at = 0;
    for (const b of blocks) {
      out.set(b, at);
      at += b.length;
    }
    return out;
  }

  it('reads tar, pax long names, skips folders', () => {
    const pax = `${'path=very/long/name.txt'.length + 4} path=very/long/name.txt\n`;
    const bytes = tar([{ name: 'dir/', data: '', type: '5' }, { name: 'a.txt', data: 'alpha' }, { name: 'PaxHeader', data: pax, type: 'x' }, { name: 'short', data: 'bravo' }]);
    expect(isTar(bytes)).toBe(true);
    const entries = readTar(bytes, 1e9);
    expect(entries.map((e) => [e.name, new TextDecoder().decode(e.data)])).toEqual([
      ['a.txt', 'alpha'],
      ['very/long/name.txt', 'bravo'],
    ]);
    expect(entries[0]?.modified?.getTime()).toBe(1700000000 * 1000);
  });

  it('opens .tar.gz, .gz, .zip and stops at the size limit', () => {
    const tgz = gzipSync(tar([{ name: 'x/y.txt', data: 'yes' }]));
    expect(Object.keys(openArchive(tgz, 'logs.tgz').contents)).toEqual(['x/y.txt']);
    const gz = openArchive(gzipSync(strToU8('hello')), 'notes.txt.gz');
    expect(gz.entries[0]?.name).toBe('notes.txt');
    expect(Object.keys(openArchive(zipSync({ 'z.txt': strToU8('z') }), 'a.zip').contents)).toEqual(['z.txt']);
    expect(() => gunzipLimited(gzipSync(new Uint8Array(3 * 1024 * 1024)), 1024 * 1024)).toThrow(/more than 1 MB/);
    expect(() => openArchive(strToU8('plain text, not an archive'), 'x.zip')).toThrow(/not a ZIP, TAR or GZ/);
    expect(gunzippedName('a.tar.gz')).toBe('a.tar');
    // A ZIP after a stub (self-extracting archive) still opens.
    const zip = zipSync({ 's.txt': strToU8('s') });
    const sfx = new Uint8Array([...strToU8('MZstub'), ...zip]);
    // Real self-extracting archives count offsets from the start of the file: shift them by the stub.
    const v = new DataView(sfx.buffer);
    const eocd = sfx.length - 22;
    const cd = v.getUint32(eocd + 16, true) + 6;
    v.setUint32(eocd + 16, cd, true);
    v.setUint32(cd + 42, v.getUint32(cd + 42, true) + 6, true);
    expect(Object.keys(openArchive(sfx, 'setup.zip').contents)).toEqual(['s.txt']);
    const proto = openArchive(tar([{ name: '__proto__', data: 'p' }]), 'p.tar');
    expect(Object.keys(proto.contents)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('registry', () => {
  it('new tools and formats are registered', () => {
    for (const id of ['merge-videos', 'add-subtitles', 'subtitle-converter', 'text-redactor', 'text-extract', 'batch-rename', 'barcode-generator', 'color-converter']) {
      expect(getToolById(id), id).toBeTruthy();
    }
    expect(getToolById('video-convert')?.outputs.map((o) => o.value)).toEqual(['mp4', 'webm', 'mov', 'mkv']);
    expect(getToolById('video-convert')?.inputs.extensions).toContain('gif');
    expect(getToolById('audio-convert')?.outputs.map((o) => o.value)).toEqual(expect.arrayContaining(['opus', 'webm']));
    for (const id of ['excel-to-csv', 'excel-to-json', 'excel-to-pdf', 'data-viewer']) expect(getToolById(id)?.inputs.extensions).toContain('ods');
    expect(getToolById('extract-zip')?.inputs.extensions).toEqual(['zip', 'tar', 'gz', 'tgz']);
  });
});
