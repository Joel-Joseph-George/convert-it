/** "a PDF" → "another PDF", "an audio file" → "another audio file", "photos" → "more photos", "the first PDF" → "another file". */
export function moreOf(categoryName: string): string {
  const name = categoryName.trim();
  if (/^the\s/i.test(name)) return 'another file';
  const single = /^(?:a|an)\s+(.+)$/i.exec(name);
  return single ? `another ${single[1]}` : `more ${name}`;
}
