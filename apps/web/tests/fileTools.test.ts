import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createZipArchive } from '@/features/engines/zipUtil';
import { archiveName, zipCreate } from '@/tools/instant/zipCreate';
import { extractZip, fileNameOf, listZipEntries, zipExtract } from '@/tools/instant/zipExtract';
import { algorithmsFor, fileHash, hashBytes, normalizeHash } from '@/tools/instant/fileHash';
import { normalizeColor, qrPayload, qrSvg, vcardPayload, wifiPayload } from '@/tools/instant/qrCode';
import { asText, base64, base64ToBytes, bytesToBase64, encodeText, sniffMime, toDataUrl } from '@/tools/instant/base64';
import type { InstantOutput } from '@/tools/instant/types';

const ofKind = <K extends InstantOutput['kind']>(out: InstantOutput[], kind: K) =>
  out.filter((o): o is Extract<InstantOutput, { kind: K }> => o.kind === kind);

const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

describe('ZIP tools', () => {
  it('names the archive', () => {
    expect(archiveName([new File(['x'], 'report.pdf')])).toBe('report.zip');
    expect(archiveName([new File(['x'], 'a'), new File(['y'], 'b')])).toBe('files.zip');
  });

  it('round-trips files through Create ZIP and Extract ZIP', async () => {
    const files = [new File(['hello'], 'a.txt'), new File([new Uint8Array([0, 1, 2, 255])], 'b.bin'), new File(['again'], 'a.txt')];
    const out = await zipCreate.run({ text: '', files }, {});
    const zip = ofKind(out, 'file')[0];
    expect(zip?.filename).toBe('files.zip');
    expect(ofKind(out, 'table')[0]?.rows.map((r) => r[0])).toEqual(['a.txt', 'b.bin', 'a (1).txt']);

    const bytes = await bytesOf(zip?.blob as Blob);
    const contents = extractZip(bytes);
    expect(Object.keys(contents)).toEqual(['a.txt', 'b.bin', 'a (1).txt']);
    expect(new TextDecoder().decode(contents['a.txt'])).toBe('hello');
    expect(Array.from(contents['b.bin'] ?? [])).toEqual([0, 1, 2, 255]);

    const entries = listZipEntries(bytes);
    expect(entries.map((e) => [e.name, e.size])).toEqual([
      ['a.txt', 5],
      ['b.bin', 4],
      ['a (1).txt', 5],
    ]);
    expect(entries[0]?.modified).toBeInstanceOf(Date);
  });

  it('lists folders, nested paths and DOS dates from a compressed ZIP', () => {
    const mtime = new Date(2024, 4, 17, 10, 30, 0);
    const bytes = zipSync({ 'docs/': [new Uint8Array(0), {}], 'docs/readme.md': [strToU8('# Hi'), { mtime }], 'top.txt': strToU8('x'.repeat(1000)) });
    const entries = listZipEntries(bytes);
    expect(entries.map((e) => e.name)).toEqual(['docs/', 'docs/readme.md', 'top.txt']);
    expect(entries[0]?.directory).toBe(true);
    expect(entries[1]?.modified?.getTime()).toBe(mtime.getTime());
    expect(entries[2]?.size).toBe(1000);
    expect(Object.keys(extractZip(bytes))).toEqual(['docs/readme.md', 'top.txt']);
    expect(fileNameOf('docs/readme.md')).toBe('readme.md');
  });

  it('extracts with a table and one download per file', async () => {
    const bytes = zipSync({ 'one.txt': strToU8('1'), 'sub/two.txt': strToU8('22') });
    const out = await zipExtract.run({ text: '', files: [new File([bytes as BlobPart], 'pack.zip')] }, {});
    expect(ofKind(out, 'message')[0]?.text).toMatch(/^2 files/);
    expect(ofKind(out, 'table')[0]?.rows.map((r) => r[0])).toEqual(['one.txt', 'sub/two.txt']);
    const downloads = ofKind(out, 'file');
    expect(downloads.map((f) => f.filename)).toEqual(['one.txt', 'two.txt']);
    expect(new TextDecoder().decode(await bytesOf(downloads[1]?.blob as Blob))).toBe('22');
  });

  it('reports a file that is not a ZIP', async () => {
    const out = await zipExtract.run({ text: '', files: [new File(['nope'], 'bad.zip')] }, {});
    expect(ofKind(out, 'message')[0]).toMatchObject({ tone: 'error' });
  });

  it('reads archives made by createZipArchive with blobs', async () => {
    const blob = await createZipArchive([{ name: 'x.txt', data: new Blob(['xyz']) }]);
    expect(new TextDecoder().decode(extractZip(await bytesOf(blob))['x.txt'])).toBe('xyz');
  });
});

describe('File hash', () => {
  const abc = strToU8('abc');

  it('matches the standard test vectors', async () => {
    expect(await hashBytes(abc, 'SHA-256')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await hashBytes(abc, 'SHA-1')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(await hashBytes(abc, 'SHA-512')).toBe(
      'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    );
    expect(await hashBytes(new Uint8Array(0), 'SHA-256')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('normalizes expected hashes and picks algorithms', () => {
    expect(normalizeHash(' SHA256: BA78 16BF ')).toBe('ba7816bf');
    expect(normalizeHash('a9:99:3e')).toBe('a9993e');
    expect(algorithmsFor('SHA-1')).toEqual(['SHA-1']);
    expect(algorithmsFor('all')).toEqual(['SHA-256', 'SHA-1', 'SHA-512']);
  });

  it('shows hashes and says whether the expected one matches', async () => {
    const file = new File(['abc'], 'abc.txt');
    const out = await fileHash.run({ text: '', files: [file] }, { algorithm: 'all', expected: 'A9993E364706816ABA3E25717850C26C9CD0D89D' });
    expect(ofKind(out, 'message')[0]).toMatchObject({ tone: 'ok' });
    expect(ofKind(out, 'message')[0]?.text).toMatch(/SHA-1 of abc\.txt/);
    expect(ofKind(out, 'text').map((t) => t.label)).toEqual(['SHA-256', 'SHA-1', 'SHA-512']);

    const miss = await fileHash.run({ text: '', files: [file, new File(['x'], 'x.txt')] }, { algorithm: 'SHA-256', expected: 'deadbeef' });
    expect(ofKind(miss, 'message')[0]).toMatchObject({ tone: 'error' });
    expect(ofKind(miss, 'table')[0]?.rows).toHaveLength(2);
  });
});

describe('QR code', () => {
  it('builds Wi-Fi payloads with escaping', () => {
    expect(wifiPayload({ ssid: 'Home', password: 'secret', encryption: 'WPA' })).toBe('WIFI:T:WPA;S:Home;P:secret;;');
    expect(wifiPayload({ ssid: 'My;Net', password: 'a"b:c\\', encryption: 'WEP', hidden: true })).toBe(
      'WIFI:T:WEP;S:My\\;Net;P:a\\"b\\:c\\\\;H:true;;',
    );
    expect(wifiPayload({ ssid: 'Cafe', password: 'ignored', encryption: 'nopass' })).toBe('WIFI:T:nopass;S:Cafe;;');
  });

  it('builds vCard payloads', () => {
    expect(vcardPayload({ name: 'Ada King Lovelace', phone: '+44 20 1234', email: 'ada@example.com', organisation: 'Analytical, Ltd' })).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'N:Lovelace;Ada King;;;',
        'FN:Ada King Lovelace',
        'ORG:Analytical\\, Ltd',
        'TEL;TYPE=CELL:+44 20 1234',
        'EMAIL:ada@example.com',
        'END:VCARD',
      ].join('\r\n'),
    );
    expect(vcardPayload({ name: 'Cher' })).toBe('BEGIN:VCARD\r\nVERSION:3.0\r\nN:;Cher;;;\r\nFN:Cher\r\nEND:VCARD');
  });

  it('picks the payload from the options', () => {
    expect(qrPayload(' https://example.com ', { type: 'text' })).toBe('https://example.com');
    expect(qrPayload('ignored', { type: 'wifi', ssid: 'Net', wifiPassword: 'pw', encryption: 'WPA', hidden: false })).toBe('WIFI:T:WPA;S:Net;P:pw;;');
    expect(qrPayload('', { type: 'wifi', ssid: '' })).toBe('');
    expect(qrPayload('', { type: 'contact', contactName: 'Bo' })).toContain('FN:Bo');
  });

  it('checks colours', () => {
    expect(normalizeColor('#ABC')).toBe('#aabbcc');
    expect(normalizeColor('112233')).toBe('#112233');
    expect(normalizeColor('red')).toBeNull();
  });

  it('draws an SVG with the chosen colours', async () => {
    const svg = await qrSvg('hello', { size: '256', errorCorrection: 'H' }, '#112233', '#ffffff');
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain('#112233');
  });
});

describe('Base64', () => {
  it('round-trips text, including Unicode', () => {
    expect(encodeText('hello')).toBe('aGVsbG8=');
    const text = 'Grüße, 世界 🙂';
    expect(new TextDecoder().decode(base64ToBytes(encodeText(text)).bytes)).toBe(text);
  });

  it('handles URL-safe Base64, missing padding and line breaks', () => {
    const bytes = new Uint8Array([251, 255, 191, 0]);
    expect(bytesToBase64(bytes)).toBe('+/+/AA==');
    expect(bytesToBase64(bytes, true)).toBe('-_-_AA');
    expect(Array.from(base64ToBytes('-_-_AA').bytes)).toEqual([251, 255, 191, 0]);
    expect(new TextDecoder().decode(base64ToBytes('aGVs\nbG8').bytes)).toBe('hello');
    expect(() => base64ToBytes('not base64!')).toThrow(/valid Base64/);
    expect(() => base64ToBytes('abcde')).toThrow();
  });

  it('round-trips large binary data', () => {
    const big = new Uint8Array(100_003).map((_, i) => (i * 31) % 256);
    expect(Array.from(base64ToBytes(bytesToBase64(big)).bytes)).toEqual(Array.from(big));
  });

  it('reads and writes data: URLs', () => {
    expect(toDataUrl(strToU8('hi'), 'text/plain')).toBe('data:text/plain;base64,aGk=');
    expect(base64ToBytes('data:image/png;base64,iVBORw0KGgo=')).toMatchObject({ mime: 'image/png' });
    expect(new TextDecoder().decode(base64ToBytes('data:,Hello%20there').bytes)).toBe('Hello there');
  });

  it('tells text from binary and sniffs file types', () => {
    expect(asText(strToU8('plain\ntext'))).toBe('plain\ntext');
    expect(asText(new Uint8Array([0xff, 0xfe, 0x00]))).toBeNull();
    expect(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(sniffMime(strToU8('%PDF-1.7'))).toBe('application/pdf');
  });

  it('encodes and decodes text and files', async () => {
    const enc = await base64.run({ text: 'hello' }, { mode: 'encode' });
    expect(ofKind(enc, 'text')[0]?.text).toBe('aGVsbG8=');
    const url = await base64.run({ text: 'hello' }, { mode: 'encode', dataUrl: true });
    expect(ofKind(url, 'text')[0]?.text).toBe('data:text/plain;charset=utf-8;base64,aGVsbG8=');
    const dec = await base64.run({ text: 'aGVsbG8=' }, { mode: 'decode' });
    expect(ofKind(dec, 'text')[0]?.text).toBe('hello');
    expect(ofKind(dec, 'file')[0]?.filename).toBe('decoded.txt');
    const bad = await base64.run({ text: '***' }, { mode: 'decode' });
    expect(ofKind(bad, 'message')[0]).toMatchObject({ tone: 'error' });

    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xff])], 'doc.pdf', { type: 'application/pdf' });
    const encFile = await base64.run({ text: '', files: [file] }, { mode: 'encode', urlSafe: true });
    const encoded = ofKind(encFile, 'text')[0]?.text ?? '';
    expect(encoded).toBe('JVBERv8');
    const back = await base64.run({ text: encoded }, { mode: 'decode' });
    const decodedFile = ofKind(back, 'file')[0];
    expect(decodedFile?.filename).toBe('decoded.pdf');
    expect(Array.from(await bytesOf(decodedFile?.blob as Blob))).toEqual([0x25, 0x50, 0x44, 0x46, 0xff]);
  });
});
