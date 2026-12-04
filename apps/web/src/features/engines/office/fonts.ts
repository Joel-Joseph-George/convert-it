/**
 * Word, Excel and PowerPoint files mostly use Calibri and Cambria, which are
 * Microsoft fonts most visitors don't have. Without them the browser falls back
 * to Times or Arial, text gets wider or narrower, and lines break in different
 * places than in Word. Carlito and Caladea are free fonts made to have exactly
 * the same character widths (SIL OFL 1.1), so they keep Word's line breaks.
 *
 * They are registered both under their own names and as "Calibri" / "Cambria"
 * (with the real font first, when this computer has it), so the rendered
 * document picks them up without being changed. Loaded only by the Office
 * engine; the browser downloads only the subsets a document uses.
 */

/** Microsoft font → the free font with the same metrics. */
export const METRIC_TWINS: Record<string, 'Carlito' | 'Caladea'> = {
  Calibri: 'Carlito',
  'Calibri Light': 'Carlito',
  Cambria: 'Caladea',
};

/**
 * Fontsource's @font-face rules for one family, renamed to `alias`, with the
 * installed font tried first: `src: local("Calibri"), url(...)`.
 */
export function aliasFontFaces(css: string, family: string, alias: string): string {
  return css
    .replace(new RegExp(`font-family:\\s*['"]?${family}['"]?`, 'g'), `font-family: '${alias}'`)
    .replace(/src:\s*/g, `src: local('${alias}'), `);
}

let loaded: Promise<void> | null = null;

/** Add the fonts to the page once. Safe to call before every conversion. */
export function loadOfficeFonts(): Promise<void> {
  loaded ??= (async () => {
    const sheets = await Promise.all([
      import('@fontsource/carlito/400.css?inline'),
      import('@fontsource/carlito/400-italic.css?inline'),
      import('@fontsource/carlito/700.css?inline'),
      import('@fontsource/carlito/700-italic.css?inline'),
      import('@fontsource/caladea/400.css?inline'),
      import('@fontsource/caladea/400-italic.css?inline'),
      import('@fontsource/caladea/700.css?inline'),
      import('@fontsource/caladea/700-italic.css?inline'),
    ]);
    const carlito = sheets.slice(0, 4).map((m) => m.default).join('\n');
    const caladea = sheets.slice(4).map((m) => m.default).join('\n');
    const css = [carlito, caladea];
    for (const [microsoft, twin] of Object.entries(METRIC_TWINS)) {
      css.push(aliasFontFaces(twin === 'Carlito' ? carlito : caladea, twin, microsoft));
    }
    const style = document.createElement('style');
    style.dataset.officeFonts = '';
    style.textContent = css.join('\n');
    document.head.append(style);
  })().catch((err: unknown) => {
    // A failed download only means fallback fonts; try again next time.
    loaded = null;
    console.warn('Office fonts could not be loaded', err);
  });
  return loaded;
}
