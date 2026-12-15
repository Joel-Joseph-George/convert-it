import { getToolById } from '@/features/registry/tools';
import { useQueueStore } from '@/features/queue/queueStore';
import { setPdfEditorHandoff, setPdfToolHandoff, setSignPdfHandoff } from './handoff';

export interface PdfTarget {
  id: string;
  label: string;
  /** How the tool takes the file: its own page's handoff, or the convert queue. */
  via: 'editor' | 'sign' | 'page' | 'queue';
}

/** Tools a finished PDF can go on to, in the order people usually want them. */
export const PDF_TARGETS: PdfTarget[] = [
  { id: 'pdf-editor', label: 'Edit pages (merge, reorder, rotate)', via: 'editor' },
  { id: 'annotate-pdf', label: 'Annotate (highlight, draw, comment)', via: 'page' },
  { id: 'sign-pdf', label: 'Sign', via: 'sign' },
  { id: 'compress-pdf', label: 'Compress', via: 'queue' },
  { id: 'pdf-to-images', label: 'Save pages as images', via: 'queue' },
  { id: 'pdf-to-word', label: 'Convert to Word', via: 'queue' },
  { id: 'pdf-to-powerpoint', label: 'Convert to PowerPoint', via: 'queue' },
  { id: 'ocr-pdf', label: 'Make searchable (OCR)', via: 'queue' },
  { id: 'protect-pdf', label: 'Add a password', via: 'queue' },
];

/** Hand `file` to the target tool; the caller then navigates to it. */
export function handPdfTo(target: PdfTarget, file: File): void {
  if (target.via === 'editor') setPdfEditorHandoff([file]);
  else if (target.via === 'sign') setSignPdfHandoff(file);
  else if (target.via === 'page') setPdfToolHandoff(target.id, file);
  else {
    const def = getToolById(target.id);
    useQueueStore.getState().addFiles(target.id, [file], def?.outputs[0]?.value ?? 'pdf');
  }
}

/** A saved PDF as a File, to hand on to the next tool. */
export function pdfFile(data: Blob | Uint8Array, name: string): File {
  return new File([data as BlobPart], name, { type: 'application/pdf' });
}
