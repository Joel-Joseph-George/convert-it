/**
 * Passes files shared to ConvertIt (Web Share Target) to the PDF Editor
 * without a round trip through the URL.
 */
let pending: File[] = [];

export function setPdfEditorHandoff(files: File[]): void {
  pending = files;
}

/** Read and clear. */
export function takePdfEditorHandoff(): File[] {
  const files = pending;
  pending = [];
  return files;
}

/** A PDF dropped on the home page, waiting for Sign PDF to open. */
let pendingSign: File | null = null;

export function setSignPdfHandoff(file: File): void {
  pendingSign = file;
}

/** Read and clear. */
export function takeSignPdfHandoff(): File | null {
  const file = pendingSign;
  pendingSign = null;
  return file;
}
