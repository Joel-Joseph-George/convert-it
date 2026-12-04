import { createZipArchive, dedupeZipNames, totalZipBytes } from '@/features/engines/zipUtil';
import { formatBytes, type InstantTool } from './types';

/** Archive name: the one file's name, or "files" for several. */
export function archiveName(files: readonly File[]): string {
  if (files.length !== 1) return 'files.zip';
  const name = files[0]?.name ?? 'files';
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name}.zip`;
}

export const zipCreate: InstantTool = {
  async run(input) {
    const files = input.files ?? [];
    if (files.length === 0) return [];
    const entries = files.map((f) => ({ name: f.name, data: f as Blob }));
    const blob = await createZipArchive(entries);
    const names = dedupeZipNames(files.map((f) => f.name));
    return [
      {
        kind: 'file',
        label: 'ZIP archive',
        blob,
        filename: archiveName(files),
        detail: `${files.length} ${files.length === 1 ? 'file' : 'files'}, ${formatBytes(totalZipBytes(entries))} in total`,
      },
      {
        kind: 'table',
        label: 'Contents',
        columns: ['Name', 'Size'],
        rows: files.map((f, i) => [names[i] ?? f.name, formatBytes(f.size)]),
      },
    ];
  },
};
