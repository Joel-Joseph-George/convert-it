import { baseName, type InstantTool } from './types';

export interface JsonErrorInfo {
  message: string;
  /** Offset into the text where parsing stopped. */
  offset: number;
  /** 1-based line and column of that offset. */
  line: number;
  column: number;
}

/** 1-based line and column of an offset, counting \r\n as one line break. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    const c = text[i];
    if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

class JsonSyntaxError extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

/**
 * Walk the text as JSON and report where it first goes wrong. Browsers word
 * (and place) JSON.parse errors differently, and Safari gives no position at
 * all, so the position comes from this small checker instead.
 */
export function findJsonError(text: string): JsonErrorInfo | null {
  let i = 0;
  const describe = (at: number): string => (at >= text.length ? 'end of input' : `"${text[at]}"`);
  const fail = (message: string, at = i): never => {
    throw new JsonSyntaxError(message, at);
  };
  const skipSpace = (): void => {
    while (i < text.length && ' \t\n\r'.includes(text[i] as string)) i++;
  };
  const expectWord = (word: string): void => {
    if (text.startsWith(word, i)) i += word.length;
    else fail(`Unexpected ${describe(i)}: expected a value`);
  };
  const parseString = (): void => {
    i++; // opening quote
    while (i < text.length) {
      const c = text[i] as string;
      if (c === '"') {
        i++;
        return;
      }
      if (c === '\\') {
        const next = text[i + 1];
        if (next === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail('Bad \\u escape in string', i);
          i += 6;
        } else if (next !== undefined && '"\\/bfnrt'.includes(next)) i += 2;
        else fail('Bad escape in string', i);
      } else if (c.charCodeAt(0) < 0x20) {
        fail('Line break or control character inside a string', i);
      } else i++;
    }
    fail('Unterminated string', text.length);
  };
  const parseNumber = (): void => {
    const match = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!match || match[0] === '-' || match[0] === '') fail(`Unexpected ${describe(i)}: expected a value`);
    i += (match as RegExpExecArray)[0].length;
  };
  const parseValue = (depth: number): void => {
    if (depth > 10_000) fail('Nested too deeply');
    skipSpace();
    const c = text[i];
    if (c === '{') {
      i++;
      skipSpace();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        skipSpace();
        if (text[i] !== '"') fail(`Unexpected ${describe(i)}: expected a property name in double quotes`);
        parseString();
        skipSpace();
        if (text[i] !== ':') fail(`Unexpected ${describe(i)}: expected ":" after the property name`);
        i++;
        parseValue(depth + 1);
        skipSpace();
        if (text[i] === ',') {
          i++;
          skipSpace();
          if (text[i] === '}') fail('Trailing comma before "}"');
          continue;
        }
        if (text[i] === '}') {
          i++;
          return;
        }
        fail(`Unexpected ${describe(i)}: expected "," or "}"`);
      }
    }
    if (c === '[') {
      i++;
      skipSpace();
      if (text[i] === ']') {
        i++;
        return;
      }
      for (;;) {
        parseValue(depth + 1);
        skipSpace();
        if (text[i] === ',') {
          i++;
          skipSpace();
          if (text[i] === ']') fail('Trailing comma before "]"');
          continue;
        }
        if (text[i] === ']') {
          i++;
          return;
        }
        fail(`Unexpected ${describe(i)}: expected "," or "]"`);
      }
    }
    if (c === '"') return parseString();
    if (c === 't') return expectWord('true');
    if (c === 'f') return expectWord('false');
    if (c === 'n') return expectWord('null');
    if (c === '-' || (c !== undefined && c >= '0' && c <= '9')) return parseNumber();
    if (c === "'") fail('Strings must use double quotes');
    fail(`Unexpected ${describe(i)}: expected a value`);
  };

  try {
    if (text.charCodeAt(0) === 0xfeff) i = 1;
    parseValue(0);
    skipSpace();
    if (i < text.length) fail(`Unexpected ${describe(i)} after the end of the JSON value`);
    return null;
  } catch (err) {
    if (!(err instanceof JsonSyntaxError)) throw err;
    return { message: err.message, offset: err.offset, ...lineColumn(text, err.offset) };
  }
}

export type JsonParseResult = { ok: true; value: unknown } | { ok: false; error: JsonErrorInfo };

export function parseJson(text: string): JsonParseResult {
  try {
    return { ok: true, value: JSON.parse(text.replace(/^\uFEFF/, '')) };
  } catch (err) {
    const found = findJsonError(text);
    if (found) return { ok: false, error: found };
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: { message, offset: 0, line: 1, column: 1 } };
  }
}

/** The line where parsing stopped, with a caret under the column. */
export function errorExcerpt(text: string, error: JsonErrorInfo): string {
  const lines = text.split(/\r\n|\r|\n/);
  const line = lines[error.line - 1] ?? '';
  // Long minified lines: show a window around the error.
  const start = Math.max(0, error.column - 40);
  const shown = line.slice(start, start + 80);
  return `${shown}\n${' '.repeat(error.column - 1 - start)}^`;
}

export function indentOf(choice: string | number | boolean | undefined): string | number {
  if (choice === 'tab') return '\t';
  const n = Number(choice);
  return Number.isFinite(n) && n > 0 ? n : 2;
}

export const jsonFormatter: InstantTool = {
  run(input, options) {
    if (!input.text.trim()) return [];
    const parsed = parseJson(input.text);
    if (!parsed.ok) {
      const { error } = parsed;
      return [
        { kind: 'message', tone: 'error', text: `Invalid JSON at line ${error.line}, column ${error.column}: ${error.message}` },
        { kind: 'text', label: `Line ${error.line}`, text: errorExcerpt(input.text, error) },
      ];
    }
    const base = baseName(input, 'data');
    const minify = options.mode === 'minify';
    const output = minify ? JSON.stringify(parsed.value) : JSON.stringify(parsed.value, null, indentOf(options.indent));
    return [
      { kind: 'message', tone: 'ok', text: 'Valid JSON.' },
      {
        kind: 'text',
        label: minify ? 'Minified' : 'Formatted',
        text: output,
        filename: `${base}${minify ? '.min' : ''}.json`,
        mime: 'application/json',
      },
      { kind: 'tree', label: 'Tree', value: parsed.value },
    ];
  },
};
