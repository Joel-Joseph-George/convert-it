import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { InstantOutput } from '@/tools/instant/types';
import {
  DecryptError,
  DEFAULT_ITERATIONS,
  decryptBytes,
  encryptBytes,
  FORMAT_VERSION,
  HEADER_BYTES,
  isEncryptedFile,
  IV_BYTES,
  MAX_ITERATIONS,
  safeFileName,
  SALT_BYTES,
} from '@/tools/encrypt/fileCrypto';
import {
  generatePassphrase,
  generatePassword,
  passphraseEntropy,
  passwordEntropy,
  poolFor,
  randomIndex,
  SETS,
  strengthLabel,
  typedPasswordBits,
} from '@/tools/password/generate';
import { checkFile, detectType, extensionOf, verdictFor } from '@/lib/fileSignature';
import { fileType } from '@/tools/instant/fileType';
import { decodeText, encodeText, queryOf, urlTool } from '@/tools/instant/urlTool';
import { base64UrlDecode, decodeJwt, jwtDecoder, relative } from '@/tools/instant/jwtDecoder';
import { formatInZone, guessUnit, isValidZone, localZone, parseTime, timestamp } from '@/tools/instant/timestamp';
import { classify, parseWifi } from '@/tools/qr-scanner/scan';
import { fileStem, standaloneHtml, titleOf } from '@/tools/markdown-editor/document';
import { markdownToSafeHtml } from '@/features/engines/pdf/markdownPdf';

const ofKind = <K extends InstantOutput['kind']>(out: InstantOutput[], kind: K) =>
  out.filter((o): o is Extract<InstantOutput, { kind: K }> => o.kind === kind);

/** Fewer PBKDF2 rounds keep the tests fast; the format and code path are the same. */
const FAST = { iterations: 100_000 };
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('File encryption', () => {
  it('round-trips a file and its name', async () => {
    const data = enc('secret contents ✓');
    const sealed = await encryptBytes(data, 'notes.txt', 'correct horse', FAST);
    expect(isEncryptedFile(sealed)).toBe(true);
    const opened = await decryptBytes(sealed, 'correct horse');
    expect(opened.fileName).toBe('notes.txt');
    expect(new TextDecoder().decode(opened.data)).toBe('secret contents ✓');
  });

  it('round-trips an empty file and binary data', async () => {
    const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 37) % 256);
    expect((await decryptBytes(await encryptBytes(bytes, 'b.bin', 'pw', FAST), 'pw')).data).toEqual(bytes);
    expect((await decryptBytes(await encryptBytes(new Uint8Array(), 'e', 'pw', FAST), 'pw')).data).toHaveLength(0);
  });

  it('writes the documented header: magic, version, KDF, iterations, salt, IV', async () => {
    const sealed = await encryptBytes(enc('x'), 'x', 'pw');
    expect(HEADER_BYTES).toBe(38);
    expect(new TextDecoder().decode(sealed.slice(0, 4))).toBe('CVTE');
    expect(sealed[4]).toBe(FORMAT_VERSION);
    expect(sealed[5]).toBe(1);
    expect(new DataView(sealed.buffer).getUint32(6)).toBe(DEFAULT_ITERATIONS);
    expect(DEFAULT_ITERATIONS).toBeGreaterThanOrEqual(600_000);
    // ciphertext = 2-byte name length + 1-byte name + 1 byte of data + 16-byte tag
    expect(sealed.length).toBe(HEADER_BYTES + 2 + 1 + 1 + 16);
  });

  it('uses a fresh salt and IV every time, so the same input never encrypts the same way', async () => {
    const a = await encryptBytes(enc('same'), 'f', 'pw', FAST);
    const b = await encryptBytes(enc('same'), 'f', 'pw', FAST);
    const salt = (x: Uint8Array) => x.slice(10, 10 + SALT_BYTES).join();
    const iv = (x: Uint8Array) => x.slice(10 + SALT_BYTES, 10 + SALT_BYTES + IV_BYTES).join();
    expect(salt(a)).not.toBe(salt(b));
    expect(iv(a)).not.toBe(iv(b));
    expect(a.slice(HEADER_BYTES).join()).not.toBe(b.slice(HEADER_BYTES).join());
  });

  it('rejects a wrong password', async () => {
    const sealed = await encryptBytes(enc('x'), 'x', 'right', FAST);
    await expect(decryptBytes(sealed, 'wrong')).rejects.toThrow(/Wrong password/);
    await expect(decryptBytes(sealed, '')).rejects.toBeInstanceOf(DecryptError);
  });

  it('detects tampering with the ciphertext, the tag and the header', async () => {
    const sealed = await encryptBytes(enc('important'), 'x', 'pw', FAST);
    for (const at of [HEADER_BYTES + 3, sealed.length - 1, 12 /* salt */, 30 /* IV */]) {
      const bad = sealed.slice();
      bad[at] = (bad[at] as number) ^ 0x01;
      await expect(decryptBytes(bad, 'pw'), `byte ${at}`).rejects.toThrow(/Wrong password, or the file was changed/);
    }
    // Iterations are authenticated too: a valid but different count fails.
    const iter = sealed.slice();
    new DataView(iter.buffer).setUint32(6, 100_001);
    await expect(decryptBytes(iter, 'pw')).rejects.toThrow(/changed or damaged/);
  });

  it('refuses other files, truncated files, unknown versions and absurd iteration counts', async () => {
    await expect(decryptBytes(enc('%PDF-1.7 hello'), 'pw')).rejects.toThrow(/not a file encrypted/);
    const sealed = await encryptBytes(enc('x'), 'x', 'pw', FAST);
    await expect(decryptBytes(sealed.slice(0, 40), 'pw')).rejects.toThrow(/cut short/);
    const v2 = sealed.slice();
    v2[4] = 2;
    await expect(decryptBytes(v2, 'pw')).rejects.toThrow(/version 2/);
    const huge = sealed.slice();
    new DataView(huge.buffer).setUint32(6, MAX_ITERATIONS + 1);
    await expect(decryptBytes(huge, 'pw')).rejects.toThrow(/invalid header/);
    const weak = sealed.slice();
    new DataView(weak.buffer).setUint32(6, 1);
    await expect(decryptBytes(weak, 'pw')).rejects.toThrow(/invalid header/);
  });

  it('cleans up the stored file name', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\Users\\me\\report.pdf')).toBe('report.pdf');
    expect(safeFileName('a\u0000b\nc.txt')).toBe('abc.txt');
    expect(safeFileName('..')).toBe('decrypted-file');
  });

  it('requires a password to encrypt', async () => {
    await expect(encryptBytes(enc('x'), 'x', '')).rejects.toThrow(/password/);
  });
});

describe('Password generator', () => {
  it('picks uniformly with rejection sampling', () => {
    // A source that first returns a value in the biased tail, then 5.
    const values = [2 ** 32 - 1, 5];
    const source = (buf: Uint32Array) => {
      buf[0] = values.shift() ?? 0;
      return buf;
    };
    expect(randomIndex(10, source)).toBe(5);
    expect(() => randomIndex(0)).toThrow();
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 6000; i++) counts[randomIndex(6)]++;
    for (const c of counts) expect(c).toBeGreaterThan(800);
  });

  it('uses crypto.getRandomValues', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    generatePassword({ length: 12, sets: ['lower'] });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('honours length and includes every chosen set', () => {
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword({ length: 12, sets: ['lower', 'upper', 'digits', 'symbols'] });
      expect(pw).toHaveLength(12);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[0-9]/);
      expect([...pw].some((c) => SETS.symbols.includes(c))).toBe(true);
    }
    expect(generatePassword({ length: 2, sets: ['digits'] })).toMatch(/^\d{4}$/);
    expect(generatePassword({ length: 500, sets: ['digits'] })).toHaveLength(256);
  });

  it('can avoid look-alike characters', () => {
    expect(poolFor({ sets: ['lower', 'upper', 'digits'], avoidLookAlikes: true })).not.toMatch(/[Il1O0o]/);
    for (let i = 0; i < 30; i++) expect(generatePassword({ length: 40, sets: ['upper', 'digits'], avoidLookAlikes: true })).not.toMatch(/[IO01]/);
  });

  it('makes passphrases from a word list', () => {
    const list = ['apple', 'berry', 'cherry', 'date'];
    const p = generatePassphrase(list, { words: 4, separator: '-', capitalize: true });
    expect(p.split('-')).toHaveLength(4);
    for (const w of p.split('-')) expect(list).toContain(w.toLowerCase());
    expect(p).toMatch(/^[A-Z]/);
    expect(generatePassphrase(list, { words: 3, separator: ' ', addNumber: true })).toMatch(/\d/);
  });

  it('estimates strength', () => {
    expect(passwordEntropy(20, 94)).toBeCloseTo(131.1, 0);
    expect(passphraseEntropy(5, 2048)).toBe(55);
    expect(strengthLabel(20)).toBe('Very weak');
    expect(strengthLabel(55)).toBe('Fair');
    expect(strengthLabel(80)).toBe('Strong');
    expect(strengthLabel(130)).toBe('Very strong');
    expect(typedPasswordBits('')).toBe(0);
    expect(typedPasswordBits('abc')).toBeCloseTo(3 * Math.log2(26));
  });
});

const bytes = (...parts: (number[] | string)[]): Uint8Array<ArrayBuffer> =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe('File type detector', () => {
  it('recognises common formats by their first bytes', () => {
    const cases: [Uint8Array, string][] = [
      [bytes('%PDF-1.7\n'), 'PDF document'],
      [bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), 'PNG image'],
      [bytes([0xff, 0xd8, 0xff, 0xe0]), 'JPEG image'],
      [bytes('GIF89a'), 'GIF image'],
      [bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'WebP image'],
      [bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt '), 'WAV audio'],
      [bytes([0, 0, 0, 0x18], 'ftypheic', [0, 0, 0, 0]), 'HEIC image'],
      [bytes([0, 0, 0, 0x18], 'ftypisom', [0, 0, 0, 0]), 'MP4 video'],
      [bytes([0, 0, 0, 0x18], 'ftypqt  ', [0, 0, 0, 0]), 'QuickTime video'],
      [bytes([0x1a, 0x45, 0xdf, 0xa3, 0x01], 'B\x82\x84webm'), 'WebM video'],
      [bytes('ID3', [3, 0]), 'MP3 audio'],
      [bytes([0xff, 0xfb, 0x90, 0x00]), 'MP3 audio'],
      [bytes('fLaC'), 'FLAC audio'],
      [bytes([0x1f, 0x8b, 8]), 'Gzip archive'],
      [bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'Microsoft Office 97–2003 file'],
      [bytes('MZ', [0x90, 0], new Array<number>(60).fill(0)), 'Windows program'],
      [bytes('BM', [0x46, 0, 0, 0, 0, 0, 0, 0, 0x36, 0, 0, 0, 40, 0, 0, 0]), 'BMP image'],
      [bytes('CVTE', [1, 1]), 'ConvertIt encrypted file'],
      [bytes('<?xml version="1.0"?><svg xmlns="x">'), 'SVG image'],
      [bytes('<!DOCTYPE html><html>'), 'HTML page'],
      [bytes('{"a": 1}'), 'JSON or other text'],
      [bytes('hello, world\n'), 'Plain text'],
    ];
    for (const [head, label] of cases) expect(detectType(head)?.label, label).toBe(label);
    expect(detectType(bytes([0, 1, 2, 3, 0, 0, 9]))).toBeNull();
    expect(detectType(new Uint8Array())).toBeNull();
  });

  it('tells ZIP-based formats apart', () => {
    const local = (name: string) => bytes('PK', [3, 4], new Array(26).fill(0), name);
    expect(detectType(local('mimetypeapplication/epub+zip'))?.label).toBe('EPUB e-book');
    expect(detectType(local('mimetypeapplication/vnd.oasis.opendocument.text'))?.extensions).toEqual(['odt']);
    expect(detectType(local('[Content_Types].xml'), bytes('...word/document.xml...'))?.label).toBe('Word document');
    expect(detectType(local('[Content_Types].xml'), bytes('xl/workbook.xml'))?.extensions[0]).toBe('xlsx');
    expect(detectType(local('ppt/slides/slide1.xml'))?.extensions[0]).toBe('pptx');
    expect(detectType(local('photo.jpg'))?.label).toBe('ZIP archive');
  });

  it('compares the extension with the contents', () => {
    expect(extensionOf('a.PDF')).toBe('pdf');
    expect(extensionOf('.bashrc')).toBe('');
    const png = detectType(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]));
    expect(verdictFor('png', png)).toBe('match');
    expect(verdictFor('pdf', png)).toBe('mismatch');
    expect(verdictFor('bin', null)).toBe('unknown');
  });

  it("doesn't call text files misnamed just because of how they start", () => {
    // A README that opens with a badge link, an RSS feed, a CSV whose first column is "BMI", a script starting "MZ".
    expect(verdictFor('md', detectType(bytes('[![Build](https://x/y.svg)](https://x)\n# Title\n')))).toBe('match');
    expect(verdictFor('rss', detectType(bytes('<?xml version="1.0"?><rss version="2.0">')))).toBe('match');
    const csv = detectType(bytes('BMI,Age,Weight\n22.5,30,70\n'));
    expect(csv?.label).toBe('Plain text');
    expect(verdictFor('csv', csv)).toBe('match');
    expect(detectType(bytes('MZ notes about the build: nothing to see here, just some plain words in a file.\n'))?.label).toBe('Plain text');
    // Text named like a binary type is still flagged.
    expect(verdictFor('pdf', detectType(bytes('hello')))).toBe('mismatch');
  });

  it('reads only the start (and end, for ZIPs) of a file', async () => {
    const file = new File([bytes([0xff, 0xd8, 0xff, 0xe0]), new Uint8Array(100_000)], 'photo.png');
    const slice = vi.spyOn(file, 'slice');
    const check = await checkFile(file);
    expect(check).toMatchObject({ extension: 'png', verdict: 'mismatch' });
    expect(check.detected?.label).toBe('JPEG image');
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it('runs as an instant tool for one or many files', async () => {
    const one = await fileType.run({ text: '', files: [new File([bytes('%PDF-1.4')], 'invoice.jpg')] }, {});
    expect(ofKind(one, 'message')[0]).toMatchObject({ tone: 'error' });
    expect(ofKind(one, 'message')[0]?.text).toMatch(/really a PDF document, but has \.jpg.*\.pdf/);
    const many = await fileType.run({ text: '', files: [new File([bytes('%PDF-1.4')], 'a.pdf'), new File(['plain'], 'b.txt')] }, {});
    expect(ofKind(many, 'message')[0]?.tone).toBe('ok');
    expect(ofKind(many, 'table')[0]?.rows.map((r) => r[3])).toEqual(['Matches', 'Matches']);
  });
});

describe('URL encode and decode', () => {
  it('encodes a component or a whole URL', () => {
    expect(encodeText('a b&c=d/é', 'component')).toBe('a%20b%26c%3Dd%2F%C3%A9');
    expect(encodeText('https://x.com/a b?q=1&r=é', 'url')).toBe('https://x.com/a%20b?q=1&r=%C3%A9');
  });

  it('decodes, with + as a space when asked, and explains bad escapes', () => {
    expect(decodeText('a%20b+c', true)).toBe('a b c');
    expect(decodeText('a+b', false)).toBe('a+b');
    expect(() => decodeText('100%', false)).toThrow(/broken % escape/);
  });

  it('reads query strings from URLs and bare query text', () => {
    expect(queryOf('https://x.com/p?utm_source=news&q=a%20b#top')?.rows).toEqual([
      { key: 'utm_source', value: 'news' },
      { key: 'q', value: 'a b' },
    ]);
    expect(queryOf('?a=1&b=2')?.rows).toHaveLength(2);
    expect(queryOf('just some text')).toBeNull();
  });

  it('runs as an instant tool with a parts and parameters table', () => {
    const out = urlTool.run({ text: 'https://example.com:8080/a%20b?x=1&y=two#frag' }, { mode: 'decode', plusAsSpace: true }) as InstantOutput[];
    expect(ofKind(out, 'text')[0]?.text).toBe('https://example.com:8080/a b?x=1&y=two#frag');
    const [parts, params] = ofKind(out, 'table');
    expect(parts?.rows).toContainEqual(['Port', '8080']);
    expect(parts?.rows).toContainEqual(['Path', '/a b']);
    expect(params?.rows).toEqual([
      ['x', '1'],
      ['y', 'two'],
    ]);
    const bad = urlTool.run({ text: '%E0%A4%A' }, { mode: 'decode' }) as InstantOutput[];
    expect(ofKind(bad, 'message')[0]?.tone).toBe('error');
  });
});

const b64url = (o: unknown): string => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('JWT decoder', () => {
  const header = { alg: 'HS256', typ: 'JWT' };
  const token = (payload: unknown) => `${b64url(header)}.${b64url(payload)}.c2lnbmF0dXJl`;

  it('decodes base64url text, including UTF-8', () => {
    // Latin-1 bytes are not valid UTF-8: refused rather than shown garbled.
    expect(() => base64UrlDecode(btoa('h\u00e9llo').replace(/=+$/, ''))).toThrow();
    const utf8 = btoa(String.fromCharCode(...new TextEncoder().encode('héllo ✓'))).replace(/=+$/, '');
    expect(base64UrlDecode(utf8)).toBe('héllo ✓');
    expect(() => base64UrlDecode('ab$')).toThrow(/Base64url/);
  });

  it('decodes header and payload, with or without "Bearer"', () => {
    const t = token({ sub: '42', name: 'Ada' });
    expect(decodeJwt(t)).toEqual({ header, payload: { sub: '42', name: 'Ada' }, signature: 'c2lnbmF0dXJl' });
    expect(decodeJwt(`Bearer ${t}`).payload).toEqual({ sub: '42', name: 'Ada' });
  });

  it('explains malformed tokens', () => {
    expect(() => decodeJwt('abc')).toThrow(/three parts/);
    expect(() => decodeJwt('a.b.c.d.e')).toThrow(/encrypted token/);
    expect(() => decodeJwt('###.e30.x')).toThrow(/header can't be read/);
  });

  it('always says the signature is not verified, and shows expiry', () => {
    const past = Math.floor(Date.now() / 1000) - 3600;
    const out = jwtDecoder.run({ text: token({ exp: past, iat: past - 60 }) }, {}) as InstantOutput[];
    const messages = ofKind(out, 'message');
    expect(messages[0]?.text).toMatch(/signature is NOT verified/);
    expect(messages[1]).toMatchObject({ tone: 'error' });
    expect(messages[1]?.text).toMatch(/^Expired/);
    expect(ofKind(out, 'stats')[0]?.items.map((i) => i.label)).toEqual(['Algorithm (alg)', 'Expires (exp)', 'Issued (iat)']);
    expect(ofKind(out, 'text').map((t) => t.label)).toEqual(['Header', 'Payload', 'Signature (not verified)']);
    const future = jwtDecoder.run({ text: token({ exp: past + 7200 }) }, {}) as InstantOutput[];
    expect(ofKind(future, 'message')[1]?.text).toMatch(/^Not expired/);
  });

  it('warns about unsigned tokens', () => {
    const none = `${b64url({ alg: 'none' })}.${b64url({ a: 1 })}.`;
    const out = jwtDecoder.run({ text: none }, {}) as InstantOutput[];
    expect(ofKind(out, 'message').some((m) => /unsigned/.test(m.text))).toBe(true);
  });

  it('describes times relative to now', () => {
    expect(relative(1000, 1000 * 1000 + 2 * 3600e3)).toBe('2 hours ago');
  });
});

describe('Timestamp converter', () => {
  it('guesses the unit of a number from its size', () => {
    expect(guessUnit(1_700_000_000)).toBe('s');
    expect(guessUnit(1_700_000_000_000)).toBe('ms');
    expect(guessUnit(1_700_000_000_000_000)).toBe('us');
    expect(guessUnit(1.7e18)).toBe('ns');
  });

  it('parses timestamps and dates', () => {
    expect(parseTime('1700000000').ms).toBe(1_700_000_000_000);
    expect(parseTime('1700000000000').ms).toBe(1_700_000_000_000);
    expect(parseTime('1700000000', 'ms').ms).toBe(1_700_000_000);
    expect(parseTime('-86400').ms).toBe(-86_400_000);
    expect(parseTime('2024-05-01T12:30:00Z')).toEqual({ ms: Date.UTC(2024, 4, 1, 12, 30), readAs: 'Date with a time zone' });
    expect(parseTime('2024-05-01').readAs).toBe('Date (midnight UTC)');
    expect(() => parseTime('yesterday-ish')).toThrow(/Not a date/);
    expect(() => parseTime('1e400'.replace('e', '0'.repeat(400)))).toThrow(/outside the range/);
  });

  it('formats in time zones', () => {
    const ms = Date.UTC(2024, 0, 15, 12, 0, 0);
    expect(formatInZone(ms, 'UTC')).toBe('2024-01-15 12:00:00 GMT+0');
    expect(formatInZone(ms, 'Asia/Kolkata')).toBe('2024-01-15 17:30:00 GMT+5:30');
    expect(formatInZone(ms, 'America/New_York')).toBe('2024-01-15 07:00:00 GMT-5');
    expect(isValidZone('Europe/Paris')).toBe(true);
    expect(isValidZone('Mars/Base')).toBe(false);
  });

  /** Pretend the device is in `zone`: the tool reads it from Intl, and CI runners are UTC while laptops often aren't. */
  function inZone(zone: string): () => void {
    const original = Intl.DateTimeFormat.prototype.resolvedOptions;
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...original.call(this), timeZone: zone };
    });
    return () => spy.mockRestore();
  }

  it('lists the device zone first, then UTC and the others', () => {
    const restore = inZone('Asia/Kolkata');
    try {
      const rows = ofKind(timestamp.run({ text: '1700000000' }, {}) as InstantOutput[], 'table')[0]?.rows ?? [];
      expect(rows[0]).toEqual(['Asia/Kolkata (yours)', '2023-11-15 03:43:20 GMT+5:30']);
      expect(rows.find((r) => r[0] === 'UTC')?.[1]).toBe('2023-11-14 22:13:20 GMT+0');
    } finally {
      restore();
    }
  });

  it('uses current zone names for old aliases (Chrome reports Asia/Calcutta) and Etc/UTC', () => {
    for (const [reported, shown] of [['Asia/Calcutta', 'Asia/Kolkata'], ['Etc/UTC', 'UTC'], ['Europe/Kiev', 'Europe/Kyiv']]) {
      const restore = inZone(reported as string);
      try {
        expect(localZone()).toBe(shown);
      } finally {
        restore();
      }
    }
  });

  it('gives a device in UTC one "UTC (yours)" row, not a second plain UTC row', () => {
    const restore = inZone('UTC');
    try {
      const rows = ofKind(timestamp.run({ text: '1700000000' }, {}) as InstantOutput[], 'table')[0]?.rows ?? [];
      expect(rows[0]).toEqual(['UTC (yours)', '2023-11-14 22:13:20 GMT+0']);
      expect(rows.filter((r) => /^UTC/.test(r[0] ?? ''))).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it('runs as an instant tool, with the current time when empty', () => {
    const restore = inZone('Asia/Kolkata');
    onTestFinished(restore);
    const out = timestamp.run({ text: '1700000000' }, { unit: 'auto', zone: 'Europe/Paris' }) as InstantOutput[];
    const stats = ofKind(out, 'stats')[0]?.items ?? [];
    expect(stats.find((s) => s.label === 'ISO 8601 (UTC)')?.value).toBe('2023-11-14T22:13:20.000Z');
    expect(stats.find((s) => s.label === 'Unix milliseconds')?.value).toBe('1700000000000');
    const rows = ofKind(out, 'table')[0]?.rows ?? [];
    expect(rows.find((r) => r[0] === 'Europe/Paris')?.[1]).toBe('2023-11-14 23:13:20 GMT+1');
    expect(rows.find((r) => r[0] === 'UTC')?.[1]).toBe('2023-11-14 22:13:20 GMT+0');
    const now = timestamp.run({ text: '' }, {}) as InstantOutput[];
    expect(ofKind(now, 'message')[0]?.text).toMatch(/Now/);
    const badZone = timestamp.run({ text: '0' }, { zone: 'Nowhere/City' }) as InstantOutput[];
    expect(ofKind(badZone, 'message').some((m) => m.tone === 'error')).toBe(true);
  });
});

describe('QR scanner results', () => {
  it('makes links only of http and https', () => {
    expect(classify('https://example.com/a?b=1')).toMatchObject({ kind: 'link' });
    expect(classify('https://example.com').url?.hostname).toBe('example.com');
    expect(classify('javascript:alert(1)')).toEqual({ kind: 'text', text: 'javascript:alert(1)' });
    expect(classify('data:text/html,<script>')).toMatchObject({ kind: 'text' });
    expect(classify('mailto:a@b.c').kind).toBe('email');
    expect(classify('tel:+123').kind).toBe('phone');
  });

  it('reads Wi-Fi codes, escapes included', () => {
    expect(parseWifi('WIFI:T:WPA;S:My\\;Net;P:pa\\:ss\\\\;H:true;;')).toEqual({ ssid: 'My;Net', security: 'WPA', password: 'pa:ss\\', hidden: true });
    expect(parseWifi('WIFI:S:Open;;')).toEqual({ ssid: 'Open', security: 'nopass', password: '', hidden: false });
    expect(parseWifi('hello')).toBeNull();
    expect(classify('WIFI:T:WPA;S:Home;P:x;;').kind).toBe('wifi');
  });
});

describe('Markdown editor exports', () => {
  it('keeps task-list boxes as characters, since the clean-up removes <input>', () => {
    const html = markdownToSafeHtml('- [x] done\n- [ ] todo\n\n<input type="text" value="x">');
    expect(html).toContain('☑ done');
    expect(html).toContain('☐ todo');
    expect(html).not.toContain('<input');
  });

  it('takes the title from the first heading', () => {
    expect(titleOf('intro\n\n## **My** notes ##\n# Later')).toBe('My notes');
    expect(titleOf('Big title\n=====\n')).toBe('Big title');
    expect(titleOf('no heading')).toBe('');
  });

  it('makes safe file names', () => {
    expect(fileStem('Plans: Q1/Q2?')).toBe('Plans - Q1 - Q2');
    expect(fileStem('')).toBe('document');
  });

  it('wraps HTML in a page that can run no scripts and load nothing', () => {
    const page = standaloneHtml('<p>Hi</p>', 'A <b> & "c"');
    expect(page).toMatch(/^<!DOCTYPE html>/);
    expect(page).toContain("default-src 'none'");
    expect(page).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>');
    expect(page).toContain('<p>Hi</p>');
  });
});
