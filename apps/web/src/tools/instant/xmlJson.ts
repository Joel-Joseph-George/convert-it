import { indentOf, parseJson } from './jsonFormatter';
import { baseName, type InstantTool } from './types';

/**
 * XML ⇄ JSON with the browser's own XML parser (DOMParser). Nothing is
 * fetched: browsers never load external DTDs or entities in DOMParser, and
 * documents that declare their own entities are refused before parsing, so a
 * "billion laughs" file can't blow up memory.
 */

export type XmlDirection = 'xml-to-json' | 'json-to-xml';

export interface XmlToJsonOptions {
  /** Keep attributes as "@name" keys, or drop them. */
  attributes: 'prefix' | 'ignore';
  /** 'auto': only repeated elements become arrays; 'always': every child element is an array. */
  arrays: 'auto' | 'always';
}

export const TEXT_KEY = '#text';
export const ATTR_PREFIX = '@';

export class XmlError extends Error {
  constructor(
    message: string,
    readonly line?: number,
    readonly column?: number,
  ) {
    super(message);
    this.name = 'XmlError';
  }
}

export function detectXmlDirection(text: string): XmlDirection {
  return text.trimStart().replace(/^\uFEFF/, '').startsWith('<') ? 'xml-to-json' : 'json-to-xml';
}

/** Refuse DTDs that declare entities: they can expand exponentially ("billion laughs") or point at files. */
export function assertNoEntityDeclarations(text: string): void {
  if (/<!ENTITY/i.test(text)) {
    throw new XmlError('This XML declares its own entities (<!ENTITY …>). They are not supported, because they can be used to make the parser use huge amounts of memory.');
  }
}

/** The parser's error message, with the line and column when the browser gives them. */
function parserError(doc: Document): XmlError | null {
  const err = doc.getElementsByTagName('parsererror')[0];
  if (!err) return null;
  const raw = (err.textContent ?? '').replace(/\s+/g, ' ').trim();
  // Chrome: "error on line 3 at column 5: …"; Firefox: "Line Number 3, Column 5"; jsdom: "3:5: …".
  const pos = /line(?: number)? (\d+)(?:,| at) column (\d+)/i.exec(raw) ?? /(?:^|\s)(\d+):(\d+):/.exec(raw);
  const detail = raw
    .replace(/^This page contains the following errors:\s*/i, '')
    .replace(/Below is a rendering of the page up to the first error\.?/i, '')
    .replace(/^XML Parsing Error:\s*/i, '')
    .replace(/Location:.*$/i, '')
    .trim();
  const line = pos ? Number(pos[1]) : undefined;
  const column = pos ? Number(pos[2]) : undefined;
  return new XmlError(`Invalid XML${line ? ` at line ${line}, column ${column}` : ''}: ${detail || 'the document is not well-formed.'}`, line, column);
}

export function parseXml(text: string): Document {
  if (!text.trim()) throw new XmlError('The XML is empty.');
  assertNoEntityDeclarations(text);
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml');
  } catch (err) {
    throw new XmlError(`Invalid XML: ${err instanceof Error ? err.message : String(err)}`);
  }
  const error = parserError(doc);
  if (error) throw error;
  if (!doc.documentElement) throw new XmlError('Invalid XML: there is no root element.');
  return doc;
}

function elementToValue(el: Element, o: XmlToJsonOptions): unknown {
  const obj: Record<string, unknown> = {};
  if (o.attributes === 'prefix') {
    for (const attr of Array.from(el.attributes)) obj[`${ATTR_PREFIX}${attr.name}`] = attr.value;
  }
  let text = '';
  const groups = new Map<string, unknown[]>();
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 1) {
      const child = node as Element;
      const list = groups.get(child.tagName) ?? [];
      list.push(elementToValue(child, o));
      groups.set(child.tagName, list);
    } else if (node.nodeType === 3 || node.nodeType === 4) {
      text += node.nodeValue ?? '';
    }
  }
  for (const [name, values] of groups) {
    obj[name] = o.arrays === 'always' || values.length > 1 ? values : values[0];
  }
  const trimmed = text.trim();
  if (Object.keys(obj).length === 0) return trimmed;
  if (trimmed) obj[TEXT_KEY] = trimmed;
  return obj;
}

export function xmlToValue(text: string, o: XmlToJsonOptions): unknown {
  const root = parseXml(text).documentElement;
  const value = elementToValue(root, o);
  return { [root.tagName]: o.arrays === 'always' ? [value] : value };
}

// ---- JSON → XML ----

/** A valid XML element or attribute name: bad characters become "_", and names can't start with a digit. */
export function xmlName(key: string): string {
  let name = key.replace(/[^A-Za-z0-9_.:\-·À-￿]/g, '_');
  if (!/^[A-Za-z_:À-￿]/.test(name)) name = `_${name}`;
  // Names starting with "xml" are reserved, except the real namespace ones (xmlns, xmlns:dc, xml:lang),
  // which must stay as they are or prefixed names like dc:creator lose their declaration.
  if (/^xml/i.test(name) && !/^xmlns(:|$)|^xml:/.test(name)) name = `_${name}`;
  return name;
}

const escapeText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, '&quot;');

const scalar = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function writeElement(name: string, value: unknown, indent: string, depth: number, lines: string[]): void {
  const pad = indent.repeat(depth);
  const tag = xmlName(name);
  if (Array.isArray(value)) {
    for (const item of value) writeElement(name, item, indent, depth, lines);
    return;
  }
  if (value === null || value === undefined) {
    lines.push(`${pad}<${tag}/>`);
    return;
  }
  if (typeof value !== 'object') {
    lines.push(`${pad}<${tag}>${escapeText(scalar(value))}</${tag}>`);
    return;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  const attrs = entries
    .filter(([k]) => k.startsWith(ATTR_PREFIX) && k.length > 1)
    .map(([k, v]) => ` ${xmlName(k.slice(1))}="${escapeAttr(scalar(v))}"`)
    .join('');
  const text = entries.find(([k]) => k === TEXT_KEY)?.[1];
  const children = entries.filter(([k]) => !(k.startsWith(ATTR_PREFIX) && k.length > 1) && k !== TEXT_KEY);
  if (children.length === 0) {
    lines.push(text === undefined ? `${pad}<${tag}${attrs}/>` : `${pad}<${tag}${attrs}>${escapeText(scalar(text))}</${tag}>`);
    return;
  }
  lines.push(`${pad}<${tag}${attrs}>`);
  if (text !== undefined) lines.push(`${pad}${indent}${escapeText(scalar(text))}`);
  for (const [k, v] of children) writeElement(k, v, indent, depth + 1, lines);
  lines.push(`${pad}</${tag}>`);
}

/**
 * JSON to XML. An object with a single key becomes that root element;
 * anything else is wrapped in `rootName`. Arrays repeat their element, keys
 * starting with "@" become attributes and "#text" becomes the element's text.
 */
export function valueToXml(value: unknown, { rootName = 'root', indent = '  ' }: { rootName?: string; indent?: string } = {}): string {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [];
  const single = keys.length === 1 ? (keys[0] as string) : undefined;
  const singleValue = single === undefined ? undefined : (value as Record<string, unknown>)[single];
  if (single !== undefined && !single.startsWith(ATTR_PREFIX) && single !== TEXT_KEY && !Array.isArray(singleValue)) {
    writeElement(single, singleValue, indent, 0, lines);
  } else if (Array.isArray(value)) {
    writeElement(rootName, { item: value }, indent, 0, lines);
  } else {
    writeElement(rootName, value, indent, 0, lines);
  }
  return lines.join('\n');
}

export function jsonToXml(text: string, rootName: string, indent: string): string {
  const parsed = parseJson(text);
  if (!parsed.ok) throw new Error(`Invalid JSON at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`);
  return valueToXml(parsed.value, { rootName: rootName.trim() || 'root', indent });
}

export const xmlJson: InstantTool = {
  run(input, options) {
    if (!input.text.trim()) return [];
    const forced = options.direction === 'xml-to-json' || options.direction === 'json-to-xml';
    const direction: XmlDirection = forced ? (options.direction as XmlDirection) : detectXmlDirection(input.text);
    const base = baseName(input, 'data');
    const indent = indentOf(options.indent);
    try {
      if (direction === 'xml-to-json') {
        const value = xmlToValue(input.text, {
          attributes: options.attributes === 'ignore' ? 'ignore' : 'prefix',
          arrays: options.arrays === 'always' ? 'always' : 'auto',
        });
        return [
          { kind: 'message', tone: 'info', text: forced ? 'XML → JSON' : 'Detected XML, converted to JSON.' },
          { kind: 'text', label: 'JSON', text: JSON.stringify(value, null, indent), filename: `${base}.json`, mime: 'application/json' },
        ];
      }
      const xml = jsonToXml(input.text, String(options.rootName ?? 'root'), typeof indent === 'number' ? ' '.repeat(indent) : indent);
      return [
        { kind: 'message', tone: 'info', text: forced ? 'JSON → XML' : 'Detected JSON, converted to XML.' },
        { kind: 'text', label: 'XML', text: xml, filename: `${base}.xml`, mime: 'application/xml' },
      ];
    } catch (err) {
      return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
    }
  },
};
