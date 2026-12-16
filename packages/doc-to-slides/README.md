# doc-to-slides

Turn a Word document into slides. Each section becomes a slide, its key points are picked by [TextRank](https://aclanthology.org/W04-3252/), and you get either an outline to edit or a finished `.pptx`.

- **No AI and no server.** It's plain arithmetic over the document's own sentences, so it is free, private and the same every time. Nothing is sent anywhere.
- **Works in the browser and in Node**, and on the command line.
- **Keeps what matters:** pictures and tables stay with their section, and the full text goes into the speaker notes.

Try it with an editor at **[ConvertIt: Word to PowerPoint](https://convert-it.site/tools/word-to-powerpoint)**, which is built on this package.

## Command line

```bash
npx doc-to-slides report.docx                      # writes report.pptx
npx doc-to-slides report.docx -o deck.pptx --theme dark --points 5
npx doc-to-slides report.docx --outline > outline.json
```

| Option | |
| --- | --- |
| `-o, --out <file>` | Where to write the `.pptx` (default: next to the `.docx`) |
| `-t, --theme <name>` | `light`, `dark` or `warm` (default `light`) |
| `-p, --points <n>` | Key points per slide, 1–8 (default 4) |
| `--no-agenda` | Leave out the agenda slide |
| `--outline` | Print the outline as JSON instead |

## Library

```bash
npm install doc-to-slides
```

### Word in, PowerPoint out

```ts
import { readFile, writeFile } from 'node:fs/promises';
import { docxToPptx } from 'doc-to-slides';

const pptx = await docxToPptx(await readFile('report.docx'), { theme: 'dark' });
await writeFile('report.pptx', pptx);
```

In the browser, pass `await file.arrayBuffer()` and wrap the result: `new Blob([pptx], { type: PPTX_TYPE })`.

### Outline, edit, then write

The ranking can't know what your audience cares about, so the outline also keeps every sentence that wasn't picked, best first, for an editor to offer.

```ts
import { docxToSlides, toDeck, buildPptx } from 'doc-to-slides';

const outline = await docxToSlides(bytes, { bulletsPerSlide: 4 });
// { title, subtitle, slides: [{ title, section, bullets, suggestions, images, tables, notes }] }

const deck = toDeck(outline);          // adds agenda and picture/table choices
deck.slides[0].bullets.push(deck.slides[0].suggestions[0]);
const pptx = await buildPptx(deck, { theme: 'warm' });
```

## How it reads a document

- **Title:** Word's Title style, a single top heading at the start, or a bold first line. The subtitle comes from the Subtitle style or a bold second line.
- **Slides:** one per top-level heading. Headings typed in bold, without heading styles, count too. Numbers like "1.2" are dropped from titles.
  - A section longer than 12 sentences splits at its sub-headings; still-long parts become at most 6 "continued" slides.
  - Past 40 slides, each chapter gets slides of its own instead of each sub-heading, so a thesis gives a deck rather than a book.
  - Without any headings, a slide every few sentences, titled with a short sentence from the text.
- **Bullets:** the best-ranked sentences, in document order. Opening sentences and list items count a little more. Picks that say the same thing aren't both used. Each bullet is tidied: "However," and filler like "It is important to note that" go, bracketed examples are removed, and long sentences are cut at a clause break.
- **Left out:** tables of contents, lists of figures, reference lists, dot-leader lines and an author/date line under the title. Pictures in formats PowerPoint and browsers can't both show (Word's EMF/WMF drawings) are skipped, and links to pictures on the web are never fetched.

It was tuned on real papers, theses and reports as well as made-up documents.

## Options

| `docxToSlides` / `docxToPptx` | Default | |
| --- | --- | --- |
| `bulletsPerSlide` | 4 | Key points per slide |
| `maxBulletWords` | 28 | Longer sentences are shortened (the notes keep them whole) |
| `sentencesPerChunk` | 4 | Without headings, about this many sentences per slide |
| `fallbackTitle` | — | Deck title when the document has none |
| `locale` | `'en'` | For sentence splitting |
| `theme` (pptx) | `'light'` | `light`, `dark` or `warm` |
| `agenda` (pptx) | 4+ slides | Add an agenda slide |

Also exported: `outlineFromHtml(html)` (any HTML with headings and paragraphs), `rankSentences`, `splitSentences` and the deck helpers. `outlineFromHtml` needs a `DOMParser`: browsers have one; in Node, set one from [linkedom](https://github.com/WebReflection/linkedom) (`docxToSlides` does this for you).

## Limits

- `.docx` only, not old `.doc` files.
- Bullets are the document's own sentences, shortened, never reworded.
- Ranking ignores common words, and that list is English. Other languages work, less well.

## Security

- The `.docx` is parsed into an inert document (no scripts run, nothing is fetched), and only text and pictures inside the file are used.
- pptxgenjs 4.0.1 depends on `image-size` 1.x, which `npm audit` reports for a denial-of-service bug in some image parsers. pptxgenjs only calls it for SVG files given by URL, which this package never does. To clear the warning in your project, add an override:

  ```json
  "overrides": { "pptxgenjs": { "image-size": "^2.0.4" } }
  ```

## Built with

[mammoth](https://github.com/mwilliamson/mammoth.js) reads the `.docx`, [pptxgenjs](https://github.com/gitbrent/PptxGenJS) writes the `.pptx`, and [linkedom](https://github.com/WebReflection/linkedom) stands in for the browser's DOM in Node.

MIT licence.
