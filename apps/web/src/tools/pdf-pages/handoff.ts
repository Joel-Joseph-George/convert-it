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
