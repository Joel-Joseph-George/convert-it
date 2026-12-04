import { PDFDict, PDFName, PDFRef, type PDFDocument } from 'pdf-lib';
import { loadPdf } from '@/features/engines/pdf/common';
import { baseName, formatBytes, type InstantInput, type InstantOptions, type InstantOutput, type InstantTool } from './types';

/**
 * PDF Metadata: show a PDF's title, author, dates and so on, then save a copy
 * with fields changed or with all metadata removed. pdf-lib is told not to add
 * its own Producer and dates, so the file says only what the user chose.
 */

export const TEXT_FIELDS = [
  { id: 'title', label: 'Title' },
  { id: 'author', label: 'Author' },
  { id: 'subject', label: 'Subject' },
  { id: 'keywords', label: 'Keywords' },
  { id: 'creator', label: 'Creator' },
  { id: 'producer', label: 'Producer' },
] as const;

type FieldId = (typeof TEXT_FIELDS)[number]['id'];

function formatDate(date: Date | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${date.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

function read(doc: PDFDocument, id: FieldId): string {
  switch (id) {
    case 'title':
      return doc.getTitle() ?? '';
    case 'author':
      return doc.getAuthor() ?? '';
    case 'subject':
      return doc.getSubject() ?? '';
    case 'keywords':
      return doc.getKeywords() ?? '';
    case 'creator':
      return doc.getCreator() ?? '';
    case 'producer':
      return doc.getProducer() ?? '';
  }
}

function write(doc: PDFDocument, id: FieldId, value: string): void {
  switch (id) {
    case 'title':
      return doc.setTitle(value);
    case 'author':
      return doc.setAuthor(value);
    case 'subject':
      return doc.setSubject(value);
    case 'keywords':
      // One entry keeps the text exactly as typed (pdf-lib joins a list with spaces).
      return doc.setKeywords([value]);
    case 'creator':
      return doc.setCreator(value);
    case 'producer':
      return doc.setProducer(value);
  }
}

export interface PdfMetadata {
  fields: Record<FieldId, string>;
  created: string;
  modified: string;
  pages: number;
  hasXmp: boolean;
}

export function readMetadata(doc: PDFDocument): PdfMetadata {
  const fields = Object.fromEntries(TEXT_FIELDS.map((f) => [f.id, read(doc, f.id)])) as Record<FieldId, string>;
  return {
    fields,
    created: formatDate(doc.getCreationDate()),
    modified: formatDate(doc.getModificationDate()),
    pages: doc.getPageCount(),
    hasXmp: doc.catalog.has(PDFName.of('Metadata')),
  };
}

/** Delete the document info dictionary and every XMP metadata stream, so none of it is left in the file. */
export function removeAllMetadata(doc: PDFDocument): void {
  const { context } = doc;
  const info = context.trailerInfo.Info;
  if (info instanceof PDFRef) context.delete(info);
  context.trailerInfo.Info = undefined;

  const dropFrom = (dict: PDFDict) => {
    for (const key of ['Metadata', 'PieceInfo']) {
      const value = dict.get(PDFName.of(key));
      if (value instanceof PDFRef) context.delete(value);
      dict.delete(PDFName.of(key));
    }
  };
  dropFrom(doc.catalog);
  for (const page of doc.getPages()) dropFrom(page.node);
}

/** Change the typed fields (empty means keep) and stamp the modified date. Returns the labels changed. */
export function editMetadata(doc: PDFDocument, options: InstantOptions, now = new Date()): string[] {
  const changed: string[] = [];
  for (const field of TEXT_FIELDS) {
    const value = String(options[field.id] ?? '').trim();
    if (!value || value === read(doc, field.id)) continue;
    write(doc, field.id, value);
    changed.push(field.label);
  }
  if (changed.length > 0) doc.setModificationDate(now);
  return changed;
}

function tableRows(meta: PdfMetadata): string[][] {
  return [
    ...TEXT_FIELDS.map((f) => [f.label, meta.fields[f.id] || '—']),
    ['Created', meta.created || '—'],
    ['Modified', meta.modified || '—'],
    ['Pages', String(meta.pages)],
    ['XMP metadata', meta.hasXmp ? 'Yes' : 'No'],
  ];
}

export const pdfMetadata: InstantTool = {
  async run(input: InstantInput, options: InstantOptions): Promise<InstantOutput[]> {
    const file = input.files?.[0];
    if (!file) return [];
    const bytes = new Uint8Array(await file.arrayBuffer());
    const original = await loadPdf(bytes, `"${file.name}"`);
    const outputs: InstantOutput[] = [
      {
        kind: 'table',
        label: 'Current metadata',
        columns: ['Field', 'Value'],
        rows: tableRows(readMetadata(original)),
        filename: `${baseName(input, 'document')}-metadata.csv`,
      },
    ];

    const doc = await loadPdf(bytes, `"${file.name}"`);
    let detail: string;
    let suffix: string;
    if (options.mode === 'remove') {
      removeAllMetadata(doc);
      detail = 'All metadata removed';
      suffix = 'no-metadata';
    } else {
      const changed = editMetadata(doc, options);
      if (changed.length === 0) {
        outputs.push({
          kind: 'message',
          tone: 'info',
          text: 'Type new values in the fields to change them, or choose “Remove all metadata”.',
        });
        return outputs;
      }
      detail = `Changed: ${changed.join(', ')}`;
      suffix = 'metadata';
    }
    const saved = await doc.save();
    const blob = new Blob([saved.slice().buffer], { type: 'application/pdf' });
    outputs.push({
      kind: 'file',
      label: 'Updated PDF',
      blob,
      filename: `${baseName(input, 'document')}_${suffix}.pdf`,
      detail: `${detail} · ${formatBytes(blob.size)}`,
    });
    return outputs;
  },
};
