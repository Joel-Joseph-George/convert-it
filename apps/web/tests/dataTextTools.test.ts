import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { errorExcerpt, findJsonError, jsonFormatter, lineColumn, parseJson } from '@/tools/instant/jsonFormatter';
import { detectDirection, jsonToYaml, yamlJson, yamlToJson } from '@/tools/instant/yamlJson';
import { compareTexts, countChanges, textDiff } from '@/tools/instant/textDiff';
import { cleanText, countLines, detectLineEnding, textCleaner } from '@/tools/instant/textCleaner';
import { columnStats, filterIndices, sortIndices, toNumber, toTable, type Cell } from '@/tools/data-viewer/tableData';
import { openWorkbook } from '@/tools/data-viewer/loadTable';
import type { InstantOutput } from '@/tools/instant/types';

const ofKind = <K extends InstantOutput['kind']>(out: InstantOutput[], kind: K) =>
  out.filter((o): o is Extract<InstantOutput, { kind: K }> => o.kind === kind);

describe('JSON formatter', () => {
  it('finds line and column of an offset', () => {
    expect(lineColumn('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
    expect(lineColumn('a\r\nb', 3)).toEqual({ line: 2, column: 1 });
  });

  it('accepts valid JSON', () => {
    for (const ok of ['{}', '[]', '"x"', '-1.5e3', 'true', 'null', '{"a":[1,{"b":"\\u00e9\\n"}]}', ' \n {"a" : 1 } ']) {
      expect(findJsonError(ok), ok).toBeNull();
    }
  });

  it('points at the first error', () => {
    const text = '{\n  "a": 1,\n  "b": 2,\n}';
    const err = findJsonError(text);
    expect(err).toMatchObject({ line: 4, column: 1 });
    expect(err?.message).toMatch(/Trailing comma/);
    expect(findJsonError('{"a" 1}')).toMatchObject({ line: 1, column: 6 });
    expect(findJsonError("{'a':1}")).toMatchObject({ column: 2 });
    expect(findJsonError('[1, 2')).toMatchObject({ column: 6 });
    expect(findJsonError('{"a":1} x')?.message).toMatch(/after the end/);
    expect(findJsonError('"abc')?.message).toMatch(/Unterminated/);
    expect(findJsonError('[01]')).not.toBeNull();
  });

  it('agrees with JSON.parse', () => {
    for (const t of ['{"a":}', '[,]', 'tru', '{"a":1,}', '1 2', '{"a":"\t"}']) {
      expect(() => JSON.parse(t)).toThrow();
      expect(parseJson(t).ok).toBe(false);
    }
  });

  it('shows a caret under the error', () => {
    const text = '{"a" 1}';
    const err = findJsonError(text);
    expect(err && errorExcerpt(text, err)).toBe('{"a" 1}\n     ^');
  });

  it('formats, minifies and builds a tree', async () => {
    const out = await jsonFormatter.run({ text: '{"a":[1,2],"b":{"c":true}}' }, { mode: 'format', indent: '4' });
    expect(ofKind(out, 'message')[0]?.tone).toBe('ok');
    expect(ofKind(out, 'text')[0]?.text).toBe('{\n    "a": [\n        1,\n        2\n    ],\n    "b": {\n        "c": true\n    }\n}');
    expect(ofKind(out, 'tree')[0]?.value).toEqual({ a: [1, 2], b: { c: true } });
    const tab = await jsonFormatter.run({ text: '[1]' }, { mode: 'format', indent: 'tab' });
    expect(ofKind(tab, 'text')[0]?.text).toBe('[\n\t1\n]');
    const min = await jsonFormatter.run({ text: '{ "a" : [ 1 , 2 ] }', fileName: 'x.json' }, { mode: 'minify' });
    expect(ofKind(min, 'text')[0]).toMatchObject({ text: '{"a":[1,2]}', filename: 'x.min.json' });
  });

  it('reports invalid JSON with its position', async () => {
    const out = await jsonFormatter.run({ text: '{\n "a": tru\n}' }, {});
    expect(ofKind(out, 'message')[0]).toMatchObject({ tone: 'error' });
    expect(ofKind(out, 'message')[0]?.text).toMatch(/line 2, column 7/);
    expect(await jsonFormatter.run({ text: '  ' }, {})).toEqual([]);
  });
});

describe('YAML ⇄ JSON', () => {
  it('detects the direction', () => {
    expect(detectDirection('{"a": 1}')).toBe('json-to-yaml');
    expect(detectDirection('[1, 2]')).toBe('json-to-yaml');
    expect(detectDirection('a: 1\nb: [1, 2]')).toBe('yaml-to-json');
    // Flow-style YAML that isn't JSON.
    expect(detectDirection('{a: 1}')).toBe('yaml-to-json');
  });

  it('converts both ways', () => {
    expect(JSON.parse(yamlToJson('name: Ada\ntags:\n  - math\n  - code\nage: 36\n'))).toEqual({ name: 'Ada', tags: ['math', 'code'], age: 36 });
    expect(jsonToYaml('{"name":"Ada","tags":["math"]}')).toBe('name: Ada\ntags:\n  - math\n');
    expect(JSON.parse(yamlToJson('a: 1\n---\nb: 2\n'))).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('runs with auto and forced directions and reports errors', async () => {
    const auto = await yamlJson.run({ text: 'a: 1' }, { direction: 'auto', indent: '2' });
    expect(ofKind(auto, 'text')[0]).toMatchObject({ label: 'JSON', text: '{\n  "a": 1\n}', filename: 'data.json' });
    const forced = await yamlJson.run({ text: '{"a": 1}' }, { direction: 'yaml-to-json', indent: '2' });
    expect(ofKind(forced, 'text')[0]?.label).toBe('JSON');
    const toYaml = await yamlJson.run({ text: '{"a": 1}' }, { direction: 'auto', indent: '2' });
    expect(ofKind(toYaml, 'text')[0]).toMatchObject({ label: 'YAML', text: 'a: 1\n' });
    const bad = await yamlJson.run({ text: 'a: [1, 2\nb: 3' }, { direction: 'auto' });
    expect(ofKind(bad, 'message')[0]).toMatchObject({ tone: 'error' });
    expect(ofKind(bad, 'message')[0]?.text).toMatch(/Invalid YAML/);
    const badJson = await yamlJson.run({ text: '{"a": }' }, { direction: 'json-to-yaml' });
    expect(ofKind(badJson, 'message')[0]?.text).toMatch(/Invalid JSON at line 1, column 7/);
  });
});

describe('Text diff', () => {
  const join = (parts: { value: string; added?: boolean; removed?: boolean }[], side: 'before' | 'after') =>
    parts.filter((p) => (side === 'before' ? !p.added : !p.removed)).map((p) => p.value).join('');

  it('diffs by lines and rebuilds both sides', () => {
    const before = 'one\ntwo\nthree\n';
    const after = 'one\n2\nthree\nfour\n';
    const parts = compareTexts(before, after, { mode: 'lines', ignoreCase: false, ignoreWhitespace: false });
    expect(join(parts, 'before')).toBe(before);
    expect(join(parts, 'after')).toBe(after);
    expect(countChanges(parts, 'lines')).toEqual({ added: 2, removed: 1 });
  });

  it('ignores case and whitespace when asked', () => {
    const lines = compareTexts('Hello\n  World\n', 'hello\nWorld\n', { mode: 'lines', ignoreCase: true, ignoreWhitespace: true });
    expect(lines.every((p) => !p.added && !p.removed)).toBe(true);
    const caseOnly = compareTexts('Hello', 'hello', { mode: 'lines', ignoreCase: false, ignoreWhitespace: true });
    expect(caseOnly.some((p) => p.added)).toBe(true);
    const words = compareTexts('the  quick fox', 'the quick fox', { mode: 'words', ignoreCase: false, ignoreWhitespace: true });
    expect(words.every((p) => !p.added && !p.removed)).toBe(true);
    const chars = compareTexts('a b', 'A  b', { mode: 'chars', ignoreCase: true, ignoreWhitespace: true });
    expect(chars.every((p) => !p.added && !p.removed)).toBe(true);
  });

  it('diffs by words and characters', () => {
    const words = compareTexts('the quick fox', 'the slow fox', { mode: 'words', ignoreCase: false, ignoreWhitespace: false });
    expect(words.find((p) => p.removed)?.value).toBe('quick');
    expect(words.find((p) => p.added)?.value).toBe('slow');
    const chars = compareTexts('cat', 'cut', { mode: 'chars', ignoreCase: false, ignoreWhitespace: false });
    expect(countChanges(chars, 'chars')).toEqual({ added: 1, removed: 1 });
  });

  it('reports matches and differences', async () => {
    const same = await textDiff.run({ text: 'a', text2: 'a' }, { mode: 'lines' });
    expect(same).toEqual([{ kind: 'message', tone: 'ok', text: 'No differences: the texts match.' }]);
    const out = await textDiff.run({ text: 'a\nb', text2: 'a\nc' }, { mode: 'lines' });
    expect(ofKind(out, 'stats')[0]?.items).toEqual([
      { label: 'Lines added', value: '1' },
      { label: 'Lines removed', value: '1' },
    ]);
    expect(ofKind(out, 'diff')).toHaveLength(1);
  });
});

describe('Text cleaner', () => {
  it('detects and counts lines', () => {
    expect(detectLineEnding('a\r\nb\r\n')).toBe('\r\n');
    expect(detectLineEnding('a\nb')).toBe('\n');
    expect(detectLineEnding('a\rb\rc')).toBe('\r');
    expect(countLines('')).toBe(0);
    expect(countLines('a\nb\r\nc')).toBe(3);
  });

  it('cleans with each option', () => {
    const text = '  b  \n\na   a\nb\n\n c';
    expect(cleanText(text, { trimLines: true })).toBe('b\n\na   a\nb\n\nc');
    expect(cleanText(text, { trimLines: true, removeEmpty: true, collapseSpaces: true })).toBe('b\na a\nb\nc');
    expect(cleanText(text, { trimLines: true, removeEmpty: true, dedupe: true })).toBe('b\na   a\nc');
    expect(cleanText('b\na\nC\nitem 10\nitem 2', { sort: 'asc' })).toBe('a\nb\nC\nitem 2\nitem 10');
    expect(cleanText('b\na\nc', { sort: 'desc' })).toBe('c\nb\na');
    expect(cleanText('a\nb', { lineEndings: 'crlf' })).toBe('a\r\nb');
    expect(cleanText('a\r\nb', { lineEndings: 'lf' })).toBe('a\nb');
    expect(cleanText('a\r\nb\r\n', { removeEmpty: true })).toBe('a\r\nb');
  });

  it('shows before and after line counts', async () => {
    const out = await textCleaner.run({ text: 'a\n\na\nb' }, { removeEmpty: true, dedupe: true, sort: 'none', lineEndings: 'keep' });
    const items = ofKind(out, 'stats')[0]?.items ?? [];
    expect(items.find((i) => i.label === 'Lines before')?.value).toBe('4');
    expect(items.find((i) => i.label === 'Lines after')?.value).toBe('2');
    expect(ofKind(out, 'text')[0]?.text).toBe('a\nb');
  });
});

describe('CSV & Excel viewer data', () => {
  const raw: Cell[][] = [
    ['Name', 'Score', '', 'Name'],
    ['Ada', '10', null, 'x'],
    ['bob', '2', 'y'],
    ['Cy', null, null, 'z'],
    ['dee', '1,000', null, null],
    [null, null, null, null],
  ];

  it('builds headers and pads rows', () => {
    const t = toTable(raw);
    expect(t.headers).toEqual(['Name', 'Score', 'Column 3', 'Name (2)']);
    expect(t.rows).toHaveLength(4);
    expect(t.rows[1]).toEqual(['bob', '2', 'y', null]);
  });

  it('reads numbers', () => {
    expect(toNumber('1,000')).toBe(1000);
    expect(toNumber(' -2.5 ')).toBe(-2.5);
    expect(toNumber('1e3')).toBe(1000);
    expect(toNumber('12%')).toBeNull();
    expect(toNumber('abc')).toBeNull();
  });

  it('sorts numerically and by text, empty cells last', () => {
    const t = toTable(raw);
    const all = t.rows.map((_, i) => i);
    expect(sortIndices(t.rows, all, 1, 'asc')).toEqual([1, 0, 3, 2]);
    expect(sortIndices(t.rows, all, 1, 'desc')).toEqual([3, 0, 1, 2]);
    expect(sortIndices(t.rows, all, 0, 'asc').map((i) => t.rows[i]?.[0])).toEqual(['Ada', 'bob', 'Cy', 'dee']);
  });

  it('filters across columns', () => {
    const t = toTable(raw);
    expect(filterIndices(t.rows, 'B')).toEqual([1]);
    expect(filterIndices(t.rows, '')).toEqual([0, 1, 2, 3]);
    expect(filterIndices(t.rows, 'zzz')).toEqual([]);
  });

  it('computes column stats', () => {
    const t = toTable(raw);
    const [name, score, third] = columnStats(t);
    expect(name).toMatchObject({ count: 4, empty: 0, unique: 4, numeric: null });
    expect(score).toMatchObject({ count: 3, empty: 1, unique: 3 });
    expect(score?.numeric).toEqual({ min: 2, max: 1000, mean: 1012 / 3 });
    expect(third).toMatchObject({ count: 1, empty: 3 });
    expect(columnStats(t, [0])[1]?.numeric).toEqual({ min: 10, max: 10, mean: 10 });
  });

  it('opens CSV, TSV and Excel files with the shared parser', async () => {
    const csv = await openWorkbook(new File(['a,b\n1,x\n2,y\n'], 'd.csv', { type: 'text/csv' }));
    expect(csv.sheet(csv.sheetNames[0] as string)).toEqual({ headers: ['a', 'b'], rows: [['1', 'x'], ['2', 'y']] });
    const tsv = await openWorkbook(new File(['a\tb\n1\tx, y\n'], 'd.tsv'));
    expect(tsv.sheet(tsv.sheetNames[0] as string)).toEqual({ headers: ['a', 'b'], rows: [['1', 'x, y']] });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['n'], [5]]), 'One');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['m'], ['q']]), 'Two');
    const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const xlsx = await openWorkbook(new File([bytes], 'd.xlsx'));
    expect(xlsx.sheetNames).toEqual(['One', 'Two']);
    expect(xlsx.sheet('One')).toEqual({ headers: ['n'], rows: [['5']] });
    expect(xlsx.sheet('Two').rows).toEqual([['q']]);
  });
});
