import { describe, expect, it } from 'vitest';
import { TOOLS } from '@/features/registry/tools';
import { nextTools } from '@/features/workflows/conversion';
import { handFilesTo, matchingTools } from '@/features/home/fileActions';
import { pickToolForFiles } from '@/features/share/shareInbox';
import { INSTANT_TOOLS } from '@/tools/instant';
import { takeInstantHandoff } from '@/tools/instant/handoff';
import {
  countCharacters,
  countParagraphs,
  countSentences,
  countWords,
  formatDuration,
  wordCounter,
} from '@/tools/instant/wordCounter';
import {
  camelCase,
  caseConverter,
  constantCase,
  kebabCase,
  pascalCase,
  sentenceCase,
  snakeCase,
  splitWords,
  titleCase,
} from '@/tools/instant/caseConverter';
import type { InstantOutput } from '@/tools/instant/types';

const instantTools = TOOLS.filter((t) => t.instant);

describe('instant tool registry', () => {
  it('has a loader for every instant tool, and no stray loaders', () => {
    expect(instantTools.length).toBeGreaterThan(0);
    expect(Object.keys(INSTANT_TOOLS).sort()).toEqual(instantTools.map((t) => t.id).sort());
  });

  it('marks instant tools with the instant engine and only them', () => {
    for (const tool of TOOLS) expect(tool.engine.id === 'instant').toBe(!!tool.instant);
  });

  it('loads every instant tool module', async () => {
    for (const load of Object.values(INSTANT_TOOLS)) {
      expect(typeof (await load()).run).toBe('function');
    }
  });

  it('keeps instant tools out of conversion chains', () => {
    const ids = nextTools({ toolId: 'pdf-to-text', format: 'txt', options: {} }).map((t) => t.id);
    expect(ids).not.toContain('word-counter');
    expect(ids).not.toContain('case-converter');
  });

  it('suggests them for a text file on the home page and hands the file over', () => {
    const file = new File(['hello world'], 'notes.txt', { type: 'text/plain' });
    expect(matchingTools([file]).map((t) => t.id)).toContain('word-counter');
    handFilesTo({ key: 'word-counter', toolId: 'word-counter', title: '', detail: '' }, [file]);
    expect(takeInstantHandoff('case-converter')).toBeNull();
    expect(takeInstantHandoff('word-counter')).toBe(file);
    expect(takeInstantHandoff('word-counter')).toBeNull();
  });

  it('does not pick an instant tool for a shared file (no queue to put it in)', () => {
    const tool = pickToolForFiles([new File(['x'], 'a.txt')]);
    expect(tool?.instant).toBeUndefined();
  });
});

describe('word counter', () => {
  it('counts words, characters, sentences and paragraphs', () => {
    const text = 'Hello there, world! This is a test.\n\nSecond paragraph here?';
    expect(countWords(text)).toBe(10);
    expect(countSentences(text)).toBe(3);
    expect(countParagraphs(text)).toBe(2);
    expect(countCharacters('héllo')).toBe(5);
  });

  it('counts an emoji or a flag as one character', () => {
    expect(countCharacters('👍🏽🇮🇳')).toBe(2);
  });

  it('counts words in text without spaces', () => {
    expect(countWords('我爱北京天安门')).toBeGreaterThan(1);
  });

  it('handles empty text', async () => {
    const [stats] = (await wordCounter.run({ text: '' }, {})) as InstantOutput[];
    expect(stats?.kind).toBe('stats');
    if (stats?.kind !== 'stats') return;
    expect(stats.items.find((i) => i.label === 'Words')?.value).toBe('0');
    expect(stats.items.find((i) => i.label === 'Lines')?.value).toBe('0');
    expect(stats.items.find((i) => i.label === 'Reading time')?.value).toBe('0 sec');
  });

  it('formats reading time', () => {
    expect(formatDuration(0.25)).toBe('15 sec');
    expect(formatDuration(3)).toBe('3 min');
    expect(formatDuration(65)).toBe('1 h 5 min');
    expect(formatDuration(60)).toBe('1 h');
  });
});

describe('case converter', () => {
  it('splits identifiers and phrases into words', () => {
    expect(splitWords('parseHTTPResponse_v2')).toEqual(['parse', 'http', 'response', 'v2']);
    expect(splitWords('hello-world foo')).toEqual(['hello', 'world', 'foo']);
  });

  it('converts identifier cases line by line', () => {
    const text = 'user first name\nAccount ID';
    expect(camelCase(text)).toBe('userFirstName\naccountId');
    expect(pascalCase(text)).toBe('UserFirstName\nAccountId');
    expect(snakeCase(text)).toBe('user_first_name\naccount_id');
    expect(kebabCase(text)).toBe('user-first-name\naccount-id');
    expect(constantCase(text)).toBe('USER_FIRST_NAME\nACCOUNT_ID');
  });

  it('keeps small words lowercase in titles, and acronyms and brand names as written', () => {
    expect(titleCase('the lord of the rings')).toBe('The Lord of the Rings');
    expect(titleCase('a NASA report on the iPhone')).toBe('A NASA Report on the iPhone');
  });

  it('writes sentence case', () => {
    expect(sentenceCase('HELLO THERE. i AM HERE! new line\nnext')).toBe('Hello there. I am here! New line\nNext');
  });

  it('returns every case with a download name based on the opened file', async () => {
    const outputs = (await caseConverter.run({ text: 'Hello World', fileName: 'notes.txt' }, {})) as InstantOutput[];
    const upper = outputs.find((o) => o.kind === 'text' && o.label === 'UPPER CASE');
    expect(upper).toMatchObject({ text: 'HELLO WORLD', filename: 'notes-upper.txt' });
    expect(outputs).toHaveLength(9);
    expect(await caseConverter.run({ text: '   ' }, {})).toEqual([]);
  });
});
