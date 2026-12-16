#!/usr/bin/env node
/**
 * doc-to-slides report.docx                  → report.pptx
 * doc-to-slides report.docx -o deck.pptx --theme dark --points 5
 * doc-to-slides report.docx --outline        → the outline as JSON
 */
import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { docxToSlides, docxToPptx, type ThemeId } from './index.js';

const HELP = `Usage: doc-to-slides <file.docx> [options]

Turns a Word document into a PowerPoint deck: one slide per section, with the
key points picked by TextRank. Nothing is sent anywhere.

Options:
  -o, --out <file>     Where to write the .pptx (default: next to the .docx)
  -t, --theme <name>   light, dark or warm (default: light)
  -p, --points <n>     Key points per slide, 1–8 (default: 4)
      --no-agenda      Leave out the agenda slide
      --outline        Print the outline as JSON instead of writing a .pptx
  -h, --help           Show this help
  -v, --version        Show the version
`;

const THEMES: ThemeId[] = ['light', 'dark', 'warm'];

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      theme: { type: 'string', short: 't', default: 'light' },
      points: { type: 'string', short: 'p', default: '4' },
      'no-agenda': { type: 'boolean' },
      outline: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (values.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }
  const input = positionals[0];
  if (!input || positionals.length > 1) {
    process.stderr.write(HELP);
    return 2;
  }
  const theme = values.theme as ThemeId;
  if (!THEMES.includes(theme)) throw new Error(`Unknown theme "${values.theme}". Use light, dark or warm.`);
  const points = Number(values.points);
  if (!Number.isInteger(points) || points < 1 || points > 8) throw new Error('--points must be a whole number from 1 to 8.');

  const bytes = await readFile(input);
  const name = basename(input, extname(input));
  const options = { bulletsPerSlide: points, fallbackTitle: name, theme, ...(values['no-agenda'] ? { agenda: false } : {}) };

  if (values.outline) {
    process.stdout.write(`${JSON.stringify(await docxToSlides(bytes, options), null, 2)}\n`);
    return 0;
  }
  const out = values.out ?? input.replace(/\.docx$/i, '') + '.pptx';
  await writeFile(out, await docxToPptx(bytes, options));
  process.stdout.write(`Wrote ${out}\n`);
  return 0;
}

// exitCode, not exit(): exit() can cut off output still being written to a pipe.
main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    // mammoth's message for a file that isn't a .docx is not helpful on its own.
    const text = /zip|central directory|end of data/i.test(message) ? 'This file could not be read. Is it a Word .docx document?' : message;
    process.stderr.write(`doc-to-slides: ${text}\n`);
    process.exitCode = 1;
  },
);
