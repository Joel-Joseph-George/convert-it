# doc-to-slides

Turns a Word document (`.docx`) into an editable slide outline: one slide per section, the key points picked by [TextRank](https://aclanthology.org/W04-3252/), and every other sentence kept as a suggestion. No AI model and no network: it runs in the browser on plain arithmetic.

It is used by [ConvertIt](https://convert-it.site/tools/word-to-powerpoint)'s Word to PowerPoint, which adds the editor and writes the `.pptx`.

```ts
import { docxToSlides } from 'doc-to-slides';

const outline = await docxToSlides(await file.arrayBuffer(), { bulletsPerSlide: 4 });
// { title, subtitle, slides: [{ title, section, bullets, suggestions, images, tables, notes }] }
```

- **Title:** Word's Title style, else a single top heading at the start, else `fallbackTitle`. `subtitle` comes from the Subtitle style.
- **Slides:** one per heading at the top level in use. A section of more than 12 sentences is split at its sub-headings, and a part longer than 18 sentences into at most 6 "continued" parts (`section` keeps the original name, for an agenda). Without headings, a slide every few sentences, titled with a short sentence from the text.
- **Bullets:** the best sentences in document order, tidied ("However," and filler removed, long ones cut at a clause break). Two picks that say the same thing are not both taken.
- **Pictures and tables** stay with their section (pictures inside the file only; links are never fetched). **Notes** hold the section's full text.

`outlineFromHtml(html)` does the same from HTML (headings, paragraphs, lists, tables, images). Both need `DOMParser`: a browser, or jsdom in Node.

Options: `bulletsPerSlide` (4), `maxBulletWords` (28), `sentencesPerChunk` (4, without headings), `fallbackTitle`, `locale` ('en', for sentence splitting).

Tests live in the ConvertIt app (`apps/web/tests/wordToPowerpoint.test.ts`). Licence: MIT.
