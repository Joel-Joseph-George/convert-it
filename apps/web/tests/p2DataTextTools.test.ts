import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { unzipSync, strFromU8 } from 'fflate';
import type { InstantOutput } from '@/tools/instant/types';
import { assertNoEntityDeclarations, detectXmlDirection, jsonToXml, parseXml, valueToXml, xmlJson, xmlName, xmlToValue } from '@/tools/instant/xmlJson';
import { cleanCsv, detectDelimiter, findColumn, parseCsv, toCsv } from '@/tools/instant/csv';
import { csvCleaner } from '@/tools/instant/csvCleaner';
import { readSheets, safeSheetName, sheetMerge, stackSheets } from '@/tools/instant/sheetMerge';
import { canonical, diffJson, jsonDiff } from '@/tools/instant/jsonDiff';
import { buildPattern, escapeRegExp, findReplace, MAX_MARKED } from '@/tools/instant/findReplaceCore';
import { FindReplaceRunner, SupersededError, TimeoutError, type WorkerFactory } from '@/tools/instant/findReplaceRunner';
import { findReplaceTool } from '@/tools/instant/findReplace';

const ofKind = <K extends InstantOutput['kind']>(out: InstantOutput[], kind: K) =>
  out.filter((o): o is Extract<InstantOutput, { kind: K }> => o.kind === kind);

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}

const AUTO = { attributes: 'prefix', arrays: 'auto' } as const;

describe('XML ⇄ JSON', () => {
  it('detects the direction', () => {
    expect(detectXmlDirection('  <a/>')).toBe('xml-to-json');
    expect(detectXmlDirection('﻿<a/>')).toBe('xml-to-json');
    expect(detectXmlDirection('{"a":1}')).toBe('json-to-xml');
  });

  it('converts elements, attributes, text and repeated elements', () => {
    const xml = '<library name="City"><book id="1"><title>Emma</title></book><book id="2"><title>Persuasion</title></book><note>Open <b>daily</b></note></library>';
    expect(xmlToValue(xml, AUTO)).toEqual({
      library: {
        '@name': 'City',
        book: [
          { '@id': '1', title: 'Emma' },
          { '@id': '2', title: 'Persuasion' },
        ],
        note: { b: 'daily', '#text': 'Open' },
      },
    });
  });

  it('can drop attributes and always use arrays', () => {
    expect(xmlToValue('<a x="1"><b>t</b></a>', { attributes: 'ignore', arrays: 'always' })).toEqual({ a: [{ b: ['t'] }] });
  });

  it('keeps CDATA text', () => {
    expect(xmlToValue('<a><![CDATA[<raw> & stuff]]></a>', AUTO)).toEqual({ a: '<raw> & stuff' });
  });

  it('refuses entity declarations (billion laughs) before parsing', () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;">]><lolz>&lol2;</lolz>`;
    expect(() => assertNoEntityDeclarations(bomb)).toThrow(/entities/);
    const spy = vi.spyOn(DOMParser.prototype, 'parseFromString');
    expect(() => xmlToValue(bomb, AUTO)).toThrow(/declares its own entities/);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    // External entities (XXE) are declared the same way.
    expect(() => parseXml('<!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><x>&xxe;</x>')).toThrow(/entities/);
  });

  it('reports invalid XML with its position', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/Invalid XML/);
    expect(() => parseXml('')).toThrow(/empty/);
    const out = xmlJson.run({ text: '<a>\n<b>\n</a>' }, { direction: 'auto' }) as InstantOutput[];
    const [msg] = ofKind(out, 'message');
    expect(msg?.tone).toBe('error');
    expect(msg?.text).toMatch(/Invalid XML/);
  });

  it('writes XML from JSON with attributes, text and arrays', () => {
    const xml = valueToXml({ library: { '@name': 'A & B', book: [{ title: 'Emma' }, { title: '<Persuasion>' }], '#text': 'hi' } });
    expect(xml).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<library name="A &amp; B">',
        '  hi',
        '  <book>',
        '    <title>Emma</title>',
        '  </book>',
        '  <book>',
        '    <title>&lt;Persuasion&gt;</title>',
        '  </book>',
        '</library>',
      ].join('\n'),
    );
  });

  it('wraps arrays and several keys in the root element', () => {
    expect(jsonToXml('[1, 2]', 'items', '  ')).toContain('<items>\n  <item>1</item>\n  <item>2</item>\n</items>');
    expect(jsonToXml('{"a": 1, "b": null}', 'root', '  ')).toContain('<root>\n  <a>1</a>\n  <b/>\n</root>');
    expect(() => jsonToXml('{"a":', 'root', '  ')).toThrow(/Invalid JSON at line 1/);
  });

  it('makes valid element names', () => {
    expect(xmlName('first name')).toBe('first_name');
    expect(xmlName('1st')).toBe('_1st');
    expect(xmlName('xmlThing')).toBe('_xmlThing');
    // Namespace declarations and xml: attributes are kept, so prefixed names stay declared.
    expect(xmlName('xmlns')).toBe('xmlns');
    expect(xmlName('xmlns:dc')).toBe('xmlns:dc');
    expect(xmlName('xml:lang')).toBe('xml:lang');
    expect(xmlName('<script>')).toBe('_script_');
  });

  it('round-trips JSON → XML → JSON', () => {
    const value = { feed: { '@version': '2', entry: [{ id: '1' }, { id: '2' }] } };
    expect(xmlToValue(valueToXml(value), AUTO)).toEqual(value);
  });

  it('runs as an instant tool in both directions', () => {
    const toJson = xmlJson.run({ text: '<a><b>1</b></a>', fileName: 'feed.xml' }, { direction: 'auto', indent: '2' }) as InstantOutput[];
    expect(ofKind(toJson, 'text')[0]).toMatchObject({ label: 'JSON', text: '{\n  "a": {\n    "b": "1"\n  }\n}', filename: 'feed.json' });
    const toXml = xmlJson.run({ text: '{"a":{"b":1}}' }, { direction: 'auto', indent: '2', rootName: 'root' }) as InstantOutput[];
    expect(ofKind(toXml, 'text')[0]?.text).toContain('<a>\n  <b>1</b>\n</a>');
  });
});

describe('CSV reader and writer', () => {
  it('parses quotes, escaped quotes, delimiters and line breaks in cells', () => {
    expect(parseCsv('a,"b,c","say ""hi"""\r\n1,"two\nlines",3\n', ',')).toEqual([
      ['a', 'b,c', 'say "hi"'],
      ['1', 'two\nlines', '3'],
    ]);
    expect(parseCsv('﻿a;b\n', ';')).toEqual([['a', 'b']]);
    expect(parseCsv('a,b\n,\n', ',')).toEqual([['a', 'b'], ['', '']]);
  });

  it('keeps cells as text (no number or date conversion)', () => {
    expect(parseCsv('id,date\n007,2024-01-02', ',')[1]).toEqual(['007', '2024-01-02']);
  });

  it('detects the delimiter', () => {
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('a;b;c\n1,5;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(detectDelimiter('a|b|c\n1|2|3')).toBe('|');
  });

  it('writes CSV with quoting only where needed', () => {
    expect(toCsv([['a', 'b;c', 'q"t'], [' x', 'line\nbreak', '']], ';')).toBe('a;"b;c";"q""t"\n" x";"line\nbreak";');
    const rows = [['x', 'y,z', '"']];
    expect(parseCsv(toCsv(rows, ','), ',')).toEqual(rows);
  });

  it('finds columns by name or number', () => {
    expect(findColumn('Email', ['Name', 'email'], 2)).toBe(1);
    expect(findColumn('2', undefined, 3)).toBe(1);
    expect(findColumn('9', undefined, 3)).toBe(-1);
    expect(findColumn('nope', ['a'], 1)).toBe(-1);
  });
});

describe('CSV cleaner', () => {
  const base = { trim: true, removeEmptyRows: true, removeEmptyColumns: true, dedupe: false, header: true };

  it('trims, removes empty rows and columns, and duplicates', () => {
    const rows = parseCsv('Name, Empty ,City\n Ada ,, London \n,,\nAda,,London\nGrace,,NYC\n', ',');
    const r = cleanCsv(rows, { ...base, dedupe: true });
    expect(r.rows).toEqual([
      ['Name', 'City'],
      ['Ada', 'London'],
      ['Grace', 'NYC'],
    ]);
    expect(r).toMatchObject({ removedEmptyRows: 1, removedEmptyColumns: 1, removedDuplicates: 1 });
    expect(r.trimmedCells).toBeGreaterThan(0);
  });

  it('pads ragged rows', () => {
    expect(cleanCsv([['a', 'b', 'c'], ['1']], { ...base, removeEmptyColumns: false }).rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '', ''],
    ]);
  });

  it('splits a column', () => {
    const r = cleanCsv(parseCsv('Name,Age\nAda Lovelace,36\nPlato,80', ','), { ...base, splitColumn: 'name', splitOn: ' ' });
    expect(r.rows).toEqual([
      ['Name 1', 'Name 2', 'Age'],
      ['Ada', 'Lovelace', '36'],
      ['Plato', '', '80'],
    ]);
  });

  it('merges columns', () => {
    const r = cleanCsv(parseCsv('First,Age,Last\nAda,36,Lovelace\nPlato,80,', ','), { ...base, mergeColumns: 'First, Last', mergeWith: ' ' });
    expect(r.rows).toEqual([
      ['First Last', 'Age'],
      ['Ada Lovelace', '36'],
      ['Plato', '80'],
    ]);
    expect(() => cleanCsv([['a']], { ...base, mergeColumns: 'a, missing' })).toThrow(/missing/);
    expect(() => cleanCsv([['a']], { ...base, splitColumn: 'zzz' })).toThrow(/zzz/);
  });

  it('converts between delimiters as an instant tool', () => {
    const out = csvCleaner.run({ text: 'a;b\n1;"2;3"\n', fileName: 'data.csv' }, { inputDelimiter: 'auto', outputDelimiter: '\t', header: true }) as InstantOutput[];
    expect(ofKind(out, 'message')[0]?.text).toBe('Detected semicolon-separated, saved as tab-separated.');
    expect(ofKind(out, 'text')[0]).toMatchObject({ text: 'a\tb\n1\t2;3', filename: 'data-clean.tsv' });
    expect(ofKind(out, 'table')[0]).toMatchObject({ columns: ['a', 'b'], rows: [['1', '2;3']] });
    const pipe = csvCleaner.run({ text: 'a,b\n1,2' }, { inputDelimiter: ',', outputDelimiter: '|' }) as InstantOutput[];
    expect(ofKind(pipe, 'text')[0]?.text).toBe('a|b\n1|2');
  });

  it('shows errors for bad column references', () => {
    const out = csvCleaner.run({ text: 'a,b\n1,2' }, { splitColumn: 'nope' }) as InstantOutput[];
    expect(ofKind(out, 'message')[0]).toMatchObject({ tone: 'error' });
  });
});

function xlsxFile(name: string, sheets: Record<string, unknown[][]>): File {
  const wb = XLSX.utils.book_new();
  for (const [sheet, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new File([bytes], name);
}

async function readBlob(blob: Blob): Promise<XLSX.WorkBook> {
  return XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
}

describe('Merge or split spreadsheets', () => {
  it('names sheets the way Excel allows', () => {
    const taken = new Set<string>();
    expect(safeSheetName('a/b:c?', taken)).toBe('a_b_c_');
    expect(safeSheetName('x'.repeat(40), taken)).toHaveLength(31);
    expect(safeSheetName('Data', taken)).toBe('Data');
    expect(safeSheetName('data', taken)).toBe('data (2)');
  });

  it('stacks sheets, matching columns by header', async () => {
    const sheets = await readSheets([
      new File(['Name,Age\nAda,36\n'], 'a.csv'),
      xlsxFile('b.xlsx', { People: [['age', 'name', 'City'], [80, 'Plato', 'Athens']] }),
    ]);
    expect(stackSheets(sheets, true, true)).toEqual([
      ['Source', 'Name', 'Age', 'City'],
      ['a', 'Ada', 36, null],
      ['b', 'Plato', 80, 'Athens'],
    ]);
    expect(stackSheets(sheets, false, false)).toHaveLength(4);
  });

  it('merges into one sheet as an instant tool (XLSX and CSV)', async () => {
    const files = [new File(['x,y\n1,2\n'], 'one.csv'), new File(['x,y\n3,4\n'], 'two.csv')];
    const out = await sheetMerge.run({ text: '', files }, { mode: 'stack', format: 'xlsx', header: true });
    const [file] = ofKind(out, 'file');
    expect(file?.filename).toBe('merged.xlsx');
    const wb = await readBlob(must(file).blob);
    expect(XLSX.utils.sheet_to_json(must(wb.Sheets[must(wb.SheetNames[0])]), { header: 1 })).toEqual([
      ['x', 'y'],
      [1, 2],
      [3, 4],
    ]);
    const csv = await sheetMerge.run({ text: '', files }, { mode: 'stack', format: 'csv', header: true });
    expect(await must(ofKind(csv, 'file')[0]).blob.text()).toBe('x,y\n1,2\n3,4');
  });

  it('merges into one workbook, one sheet per file or sheet', async () => {
    const files = [new File(['a\n1'], 'one.csv'), xlsxFile('book.xlsx', { S1: [['b'], [2]], S2: [['c'], [3]] })];
    const out = await sheetMerge.run({ text: '', files }, { mode: 'workbook' });
    const wb = await readBlob(must(ofKind(out, 'file')[0]).blob);
    expect(wb.SheetNames).toEqual(['one', 'book - S1', 'book - S2']);
  });

  it('splits a workbook into separate files in a ZIP', async () => {
    const files = [xlsxFile('book.xlsx', { North: [['r'], [1]], South: [['r'], [2]] })];
    const out = await sheetMerge.run({ text: '', files }, { mode: 'split', splitFormat: 'csv' });
    const [zip] = ofKind(out, 'file');
    expect(zip?.filename).toBe('book-sheets.zip');
    const entries = unzipSync(new Uint8Array(await must(zip).blob.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(['North.csv', 'South.csv']);
    expect(strFromU8(must(entries['South.csv']))).toBe('r\n2');
    const xlsx = await sheetMerge.run({ text: '', files }, { mode: 'split', splitFormat: 'xlsx' });
    const inner = unzipSync(new Uint8Array(await must(ofKind(xlsx, 'file')[0]).blob.arrayBuffer()));
    expect(XLSX.read(must(inner['North.xlsx']), { type: 'array' }).SheetNames).toEqual(['North']);
  });

  it('reports files it cannot read', async () => {
    // SheetJS reads almost anything as CSV; a broken XLSX (ZIP header, no content) fails.
    const out = await sheetMerge.run({ text: '', files: [new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])], 'bad.xlsx')] }, { mode: 'stack' });
    expect(ofKind(out, 'message')[0]).toMatchObject({ tone: 'error' });
  });
});

describe('JSON diff', () => {
  it('ignores key order', () => {
    expect(canonical({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":2}],"b":1}');
    expect(diffJson({ a: 1, b: 2 }, { b: 2, a: 1 })).toEqual([]);
  });

  it('finds added, removed and changed keys at any depth', () => {
    const before = { name: 'Ada', tags: ['a', 'b'], meta: { age: 36, 'odd key': true } };
    const after = { name: 'Ada L', tags: ['a'], meta: { age: '36', city: 'London' } };
    expect(diffJson(before, after)).toEqual([
      { kind: 'changed', path: '$.name', before: 'Ada', after: 'Ada L' },
      { kind: 'removed', path: '$.tags[1]', before: 'b' },
      { kind: 'changed', path: '$.meta.age', before: 36, after: '36' },
      { kind: 'removed', path: '$.meta["odd key"]', before: true },
      { kind: 'added', path: '$.meta.city', after: 'London' },
    ]);
  });

  it('treats a type change as a change', () => {
    expect(diffJson({ a: [] }, { a: {} })).toEqual([{ kind: 'changed', path: '$.a', before: [], after: {} }]);
    expect(diffJson(null, 0)).toHaveLength(1);
  });

  it('can ignore array order', () => {
    expect(diffJson([1, 2, 2, { a: 1 }], [{ a: 1 }, 2, 1, 2], { ignoreArrayOrder: true })).toEqual([]);
    expect(diffJson([1, 2], [2, 3], { ignoreArrayOrder: true })).toEqual([
      { kind: 'removed', path: '$[]', before: 1 },
      { kind: 'added', path: '$[]', after: 3 },
    ]);
  });

  it('runs as an instant tool', () => {
    const out = jsonDiff.run({ text: '{"a":1,"b":2}', text2: '{"a":2,"c":3}' }, {}) as InstantOutput[];
    expect(ofKind(out, 'stats')[0]?.items.map((i) => i.value)).toEqual(['1', '1', '1']);
    expect(ofKind(out, 'table')[0]?.rows).toEqual([
      ['Changed', '$.a', '1', '2'],
      ['Removed', '$.b', '2', ''],
      ['Added', '$.c', '', '3'],
    ]);
    expect(ofKind(jsonDiff.run({ text: '{"a":1}', text2: '{ "a" : 1 }' }, {}) as InstantOutput[], 'message')[0]?.tone).toBe('ok');
    expect(ofKind(jsonDiff.run({ text: '{"a":1}', text2: '{"a":' }, {}) as InstantOutput[], 'message')[0]?.text).toMatch(/^Changed: invalid JSON at line 1/);
  });
});

describe('Find & replace', () => {
  const opts = { find: '', replace: '', useRegex: false, caseSensitive: false, wholeWord: false };

  it('replaces plain text case-insensitively by default, with special characters literal', () => {
    const r = findReplace('Cat cat CAT (cat).', { ...opts, find: 'cat', replace: 'dog' });
    expect(r.count).toBe(4);
    expect(r.result).toBe('dog dog dog (dog).');
    expect(findReplace('a.b a+b', { ...opts, find: 'a.b', replace: '$1' }).result).toBe('$1 a+b');
    expect(escapeRegExp('a.b*(c)')).toBe('a\\.b\\*\\(c\\)');
  });

  it('matches case and whole words (Unicode-aware)', () => {
    expect(findReplace('Cat cat', { ...opts, find: 'cat', caseSensitive: true, replace: 'x' }).result).toBe('Cat x');
    expect(findReplace('cat concat café cat_', { ...opts, find: 'cat', wholeWord: true, replace: 'x' }).result).toBe('x concat café cat_');
    expect(findReplace('café cafés', { ...opts, find: 'café', wholeWord: true, replace: 'x' }).result).toBe('x cafés');
  });

  it('supports regular expressions with groups', () => {
    const r = findReplace('2024-05-01 and 1999-12-31', { ...opts, useRegex: true, find: '(\\d{4})-(\\d{2})-(\\d{2})', replace: '$3/$2/$1' });
    expect(r.result).toBe('01/05/2024 and 31/12/1999');
    expect(findReplace('Ada Lovelace', { ...opts, useRegex: true, find: '(?<first>\\w+) (?<last>\\w+)', replace: '$<last>, $<first> ($&) $$' }).result).toBe(
      'Lovelace, Ada (Ada Lovelace) $',
    );
    expect(findReplace('one\ntwo', { ...opts, useRegex: true, find: '^', replace: '> ' }).result).toBe('> one\n> two');
  });

  it('builds a preview of removed and added parts', () => {
    expect(findReplace('a b a', { ...opts, find: 'a', replace: 'X' }).preview).toEqual([
      { value: 'a', removed: true },
      { value: 'X', added: true },
      { value: ' b ' },
      { value: 'a', removed: true },
      { value: 'X', added: true },
    ]);
    const many = findReplace('a'.repeat(MAX_MARKED + 5), { ...opts, find: 'a', replace: 'b' });
    expect(many.count).toBe(MAX_MARKED + 5);
    expect(many.result).toBe('b'.repeat(MAX_MARKED + 5));
    expect(many.preview.at(-1)).toEqual({ value: 'aaaaa' });
  });

  it('explains invalid patterns', () => {
    expect(() => buildPattern({ find: '(', useRegex: true, caseSensitive: false, wholeWord: false })).toThrow(/^Invalid regular expression/);
  });

  it('runs as an instant tool with a count, preview and result', async () => {
    // No real workers in the test DOM: the tool then searches directly.
    vi.stubGlobal('Worker', undefined);
    const out = await findReplaceTool.run({ text: 'red green red', fileName: 'notes.txt' }, { ...opts, find: 'red', replace: 'blue' });
    expect(ofKind(out, 'stats')[0]?.items[0]).toEqual({ label: 'Matches', value: '2' });
    expect(ofKind(out, 'text')[0]).toMatchObject({ text: 'blue green blue', filename: 'notes-replaced.txt' });
    expect(ofKind(await findReplaceTool.run({ text: 'x' }, { ...opts, find: 'y' }), 'message')[0]?.text).toBe('No matches.');
    expect(ofKind(await findReplaceTool.run({ text: 'x' }, { ...opts, useRegex: true, find: '[' }), 'message')[0]?.tone).toBe('error');
    vi.unstubAllGlobals();
  });
});

describe('Review fixes', () => {
  it('round-trips namespaced XML (RSS with dc:creator) back to valid XML', () => {
    const rss = '<rss xmlns:dc="http://purl.org/dc/elements/1.1/" version="2.0"><item><dc:creator>Ana</dc:creator></item></rss>';
    const back = valueToXml(xmlToValue(rss, { attributes: 'prefix', arrays: 'auto' }));
    expect(back).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
    expect(() => parseXml(back)).not.toThrow();
  });

  it('cleans a CSV with hundreds of thousands of rows without overflowing the stack', () => {
    const rows = Array.from({ length: 300_000 }, (_, i) => [String(i), 'a b']);
    const report = cleanCsv(rows, { trim: false, removeEmptyRows: false, removeEmptyColumns: false, dedupe: false, header: false, splitColumn: '2', splitOn: ' ' });
    expect(report.rows).toHaveLength(300_000);
    expect(report.rows[0]).toEqual(['0', 'a', 'b']);
  });

  it('keeps blank and repeated header columns apart when stacking sheets', () => {
    const sheet = (aoa: unknown[][]) => ({ file: 'f', sheet: 'S', ws: XLSX.utils.aoa_to_sheet(aoa) });
    const rows = stackSheets([sheet([['Name', '', '', 'name'], ['Ana', 1, 2, 'x']])], true, false);
    expect(rows[0]).toEqual(['Name', 'Column 2', 'Column 3', 'name (2)']);
    expect(rows[1]).toEqual(['Ana', 1, 2, 'x']);
  });

  it('gives split sheets unique names in the ZIP', async () => {
    const csv = (name: string, text: string) => new File([text], name, { type: 'text/csv' });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x'], [2]]), 'Sheet1');
    const xlsx = new File([XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer], 'data.xlsx');
    const out = await sheetMerge.run({ text: '', files: [csv('data.csv', 'x\n1\n'), xlsx] }, { mode: 'split', splitFormat: 'csv' });
    const zip = out.find((o) => o.kind === 'file');
    if (zip?.kind !== 'file') throw new Error('no zip');
    const names = Object.keys(unzipSync(new Uint8Array(await zip.blob.arrayBuffer())));
    expect(names).toEqual(['data - Sheet1.csv', 'data - Sheet1 (2).csv']);
  });

  it('reports a worker that fails to load instead of blaming the pattern', async () => {
    const factory: WorkerFactory = () => {
      const worker = {
        onmessage: null as ((e: MessageEvent) => void) | null,
        onerror: null as ((e: ErrorEvent) => void) | null,
        postMessage() {
          setTimeout(() => worker.onerror?.({ preventDefault() {} } as ErrorEvent), 1);
        },
        terminate() {},
      };
      return worker;
    };
    const runner = new FindReplaceRunner(factory, 2000);
    await expect(runner.run('cat', { find: 'cat', replace: '', useRegex: false, caseSensitive: false, wholeWord: false })).rejects.toThrow('could not run');
  });
});

describe('Find & replace runner (catastrophic patterns)', () => {
  /** A fake worker: runs the job after `delay` ms, or never when it is stuck. */
  function fakeWorkers(behaviour: 'stuck' | 'ok') {
    const terminated: number[] = [];
    let made = 0;
    const factory: WorkerFactory = () => {
      const n = ++made;
      const worker = {
        onmessage: null as ((e: MessageEvent) => void) | null,
        postMessage(msg: unknown) {
          if (behaviour === 'stuck') return;
          const { id, text, options } = msg as { id: number; text: string; options: Parameters<typeof findReplace>[1] };
          setTimeout(() => worker.onmessage?.({ data: { id, ok: true, value: findReplace(text, options) } } as MessageEvent), 1);
        },
        terminate() {
          terminated.push(n);
        },
      };
      return worker;
    };
    return { factory, terminated, made: () => made };
  }

  it('stops a search that runs too long and terminates the worker', async () => {
    vi.useFakeTimers();
    const w = fakeWorkers('stuck');
    const runner = new FindReplaceRunner(w.factory, 2000);
    const pending = runner.run('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!', { find: '(a+)+$', replace: '', useRegex: true, caseSensitive: false, wholeWord: false });
    const check = expect(pending).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(2001);
    await check;
    expect(w.terminated).toEqual([1]);
    vi.useRealTimers();
  });

  it('replaces a running search with a newer one in a fresh worker', async () => {
    const w = fakeWorkers('stuck');
    const runner = new FindReplaceRunner(w.factory, 10_000);
    const first = runner.run('x', { find: 'x', replace: '', useRegex: false, caseSensitive: false, wholeWord: false });
    const firstCheck = expect(first).rejects.toBeInstanceOf(SupersededError);
    void runner.run('y', { find: 'y', replace: '', useRegex: false, caseSensitive: false, wholeWord: false }).catch(() => {});
    await firstCheck;
    expect(w.terminated).toEqual([1]);
    expect(w.made()).toBe(2);
    runner.stop();
  });

  it('returns results from the worker', async () => {
    const w = fakeWorkers('ok');
    const runner = new FindReplaceRunner(w.factory, 1000);
    await expect(runner.run('a-a', { find: 'a', replace: 'b', useRegex: false, caseSensitive: false, wholeWord: false })).resolves.toMatchObject({ count: 2, result: 'b-b' });
    // The worker is reused for the next search.
    await runner.run('a', { find: 'a', replace: 'c', useRegex: false, caseSensitive: false, wholeWord: false });
    expect(w.made()).toBe(1);
  });
});
