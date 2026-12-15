import { checkFile, type FileCheck } from '@/lib/fileSignature';
import type { InstantOutput, InstantTool } from './types';

const VERDICT: Record<FileCheck['verdict'], string> = {
  match: 'Matches',
  mismatch: 'Does not match',
  unknown: 'Unknown type',
};

function summary(check: FileCheck): InstantOutput {
  const ext = check.extension ? `.${check.extension}` : 'no extension';
  if (!check.detected) {
    return { kind: 'message', tone: 'info', text: `${check.name}: the first bytes don't match a type we know. It may be a raw data file, or a format this tool doesn't list.` };
  }
  if (check.verdict === 'match') {
    return { kind: 'message', tone: 'ok', text: `${check.name} is a ${check.detected.label}, as its extension (${ext}) says.` };
  }
  const usual = check.detected.extensions.filter(Boolean).slice(0, 4).map((e) => `.${e}`).join(', ');
  return {
    kind: 'message',
    tone: 'error',
    text: `${check.name} is really a ${check.detected.label}, but has ${ext}.${usual ? ` Files like this usually end in ${usual}.` : ''}`,
  };
}

export const fileType: InstantTool = {
  async run(input) {
    const files = input.files ?? [];
    if (files.length === 0) return [];
    const checks = await Promise.all(files.map((f) => checkFile(f)));
    if (checks.length === 1) {
      const [check] = checks as [FileCheck];
      return [
        summary(check),
        {
          kind: 'stats',
          items: [
            { label: 'Detected type', value: check.detected?.label ?? 'Unknown' },
            { label: 'MIME type', value: check.detected?.mime ?? '–' },
            { label: 'Extension', value: check.extension ? `.${check.extension}` : 'none' },
            { label: 'Extension check', value: VERDICT[check.verdict] },
          ],
        },
      ];
    }
    const mismatches = checks.filter((c) => c.verdict === 'mismatch').length;
    return [
      mismatches
        ? { kind: 'message', tone: 'error', text: `${mismatches} of ${checks.length} files have an extension that doesn't match their contents.` }
        : { kind: 'message', tone: 'ok', text: 'Every recognised file matches its extension.' },
      {
        kind: 'table',
        label: 'File types',
        columns: ['File', 'Detected type', 'MIME type', 'Extension check'],
        rows: checks.map((c) => [c.name, c.detected?.label ?? 'Unknown', c.detected?.mime ?? '', VERDICT[c.verdict]]),
        filename: 'file-types.csv',
      },
    ];
  },
};
