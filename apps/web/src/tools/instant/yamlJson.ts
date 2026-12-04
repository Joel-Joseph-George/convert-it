import { parseAllDocuments, stringify, YAMLError } from 'yaml';
import { baseName, type InstantTool } from './types';
import { indentOf, parseJson } from './jsonFormatter';

export type YamlDirection = 'yaml-to-json' | 'json-to-yaml';

/** JSON if the text starts like JSON and parses as JSON; YAML otherwise. */
export function detectDirection(text: string): YamlDirection {
  const start = text.trimStart().replace(/^\uFEFF/, '')[0];
  if (start === '{' || start === '[' || start === '"') {
    if (parseJson(text).ok) return 'json-to-yaml';
  }
  return 'yaml-to-json';
}

function yamlErrorText(err: unknown): string {
  if (err instanceof YAMLError) {
    const pos = err.linePos?.[0];
    const first = err.message.split('\n')[0] ?? err.message;
    return pos ? `Invalid YAML at line ${pos.line}, column ${pos.col}: ${first.replace(/ at line \d+, column \d+:?$/, '')}` : `Invalid YAML: ${first}`;
  }
  return `Invalid YAML: ${err instanceof Error ? err.message : String(err)}`;
}

/** YAML text to a value. Several documents (split by ---) become an array. */
export function yamlToValue(text: string): unknown {
  const docs = parseAllDocuments(text);
  if (!Array.isArray(docs)) throw new Error('Could not read this YAML.');
  for (const doc of docs) {
    const first = doc.errors[0];
    if (first) throw first;
  }
  const values = docs.map((d) => d.toJS({ maxAliasCount: 1000 }) as unknown);
  return values.length === 1 ? values[0] : values;
}

export function yamlToJson(text: string, indent: string | number = 2): string {
  return JSON.stringify(yamlToValue(text), null, indent) ?? 'null';
}

export function jsonToYaml(text: string, indent = 2): string {
  const parsed = parseJson(text);
  if (!parsed.ok) {
    const { error } = parsed;
    throw new Error(`Invalid JSON at line ${error.line}, column ${error.column}: ${error.message}`);
  }
  return stringify(parsed.value, { indent, lineWidth: 0 });
}

export const yamlJson: InstantTool = {
  run(input, options) {
    if (!input.text.trim()) return [];
    const forced = options.direction === 'yaml-to-json' || options.direction === 'json-to-yaml';
    const direction: YamlDirection = forced ? (options.direction as YamlDirection) : detectDirection(input.text);
    const base = baseName(input, 'data');
    const indent = indentOf(options.indent);
    try {
      if (direction === 'json-to-yaml') {
        const yamlText = jsonToYaml(input.text, typeof indent === 'number' ? indent : 2);
        return [
          { kind: 'message', tone: 'info', text: forced ? 'JSON → YAML' : 'Detected JSON, converted to YAML.' },
          { kind: 'text', label: 'YAML', text: yamlText, filename: `${base}.yaml`, mime: 'application/yaml' },
        ];
      }
      const json = yamlToJson(input.text, indent);
      return [
        { kind: 'message', tone: 'info', text: forced ? 'YAML → JSON' : 'Detected YAML, converted to JSON.' },
        { kind: 'text', label: 'JSON', text: json, filename: `${base}.json`, mime: 'application/json' },
      ];
    } catch (err) {
      const text = direction === 'json-to-yaml' ? (err instanceof Error ? err.message : String(err)) : yamlErrorText(err);
      return [{ kind: 'message', tone: 'error', text }];
    }
  },
};
