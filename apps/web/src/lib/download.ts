/**
 * Save a Blob as a download with the given file name. The link is added to the
 * page before the click (Firefox needs that) and the object URL is kept for a
 * minute, because iOS Safari opens its download sheet after the click returns
 * and fails if the URL is already gone.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
