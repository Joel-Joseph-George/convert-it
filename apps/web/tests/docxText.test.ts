import { describe, expect, it } from 'vitest';
import { Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import { docxTextEngine } from '@/features/engines/docxText';
import type { ConvertContext } from '@/features/engines/types';

async function sample(): Promise<File> {
  const doc = new Document({
    numbering: {
      config: [
        { reference: 'steps', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.' }] },
      ],
    },
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Quarterly report')] }),
          new Paragraph({
            children: [
              new TextRun('Sales were '),
              new TextRun({ text: 'up', bold: true }),
              new TextRun({ text: ' 12%', bold: true }),
              new TextRun(' and '),
              new TextRun({ text: 'costs', italics: true }),
              new TextRun(' fell. <script> stays text.'),
            ],
          }),
          new Paragraph({
            children: [
              new ExternalHyperlink({ link: 'https://example.com/plan', children: [new TextRun('the plan')] }),
              new ExternalHyperlink({ link: 'javascript:alert(1)', children: [new TextRun(' bad link')] }),
            ],
          }),
          new Paragraph({ text: 'Apples', bullet: { level: 0 } }),
          new Paragraph({ text: 'Pears', bullet: { level: 1 } }),
          new Paragraph({ text: 'Open the file', numbering: { reference: 'steps', level: 0 } }),
          new Paragraph({ text: 'Save it', numbering: { reference: 'steps', level: 0 } }),
          new Table({
            rows: [
              new TableRow({ children: [new TableCell({ children: [new Paragraph('Region')] }), new TableCell({ children: [new Paragraph('Total')] })] }),
              new TableRow({ children: [new TableCell({ children: [new Paragraph('North')] }), new TableCell({ children: [new Paragraph('a|b')] })] }),
            ],
          }),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  return new File([blob], 'report.docx');
}

const ctx: ConvertContext = { onProgress: () => {} } as unknown as ConvertContext;

async function convert(target: string): Promise<string> {
  const [out] = await docxTextEngine.run([await sample()], {}, target, ctx);
  if (!out) throw new Error('no result');
  expect(out.filename).toBe(`report.${target}`);
  return out.blob.text();
}

describe('Word to Text & HTML', () => {
  it('writes clean HTML with headings, styles, safe links, lists and tables', async () => {
    const html = await convert('html');
    expect(html).toContain('<h1>Quarterly report</h1>');
    expect(html).toContain('<strong>up 12%</strong>');
    expect(html).toContain('<em>costs</em>');
    expect(html).toContain('&lt;script&gt; stays text.');
    expect(html).toContain('<a href="https://example.com/plan">the plan</a>');
    expect(html).not.toContain('javascript:');
    expect(html).toMatch(/<ul><li>Apples<ul><li>Pears<\/li><\/ul><\/li><\/ul>/);
    expect(html).toMatch(/<ol><li>Open the file<\/li><li>Save it<\/li><\/ol>/);
    expect(html).toContain('<th>Region</th>');
    expect(html).toContain('<td>North</td>');
  });

  it('writes Markdown', async () => {
    const md = await convert('md');
    expect(md).toContain('# Quarterly report');
    expect(md).toContain('Sales were **up 12%** and *costs* fell.');
    expect(md).toContain('[the plan](https://example.com/plan)');
    expect(md).toContain('- Apples\n   - Pears');
    expect(md).toContain('1. Open the file\n2. Save it');
    expect(md).toContain('| Region | Total |\n| --- | --- |\n| North | a\\|b |');
    // HTML in the text must not become live HTML in a Markdown renderer.
    expect(md).toContain('fell. \\<script> stays text.');
  });

  it('writes plain text', async () => {
    const txt = await convert('txt');
    expect(txt.startsWith('Quarterly report\n\nSales were up 12% and costs fell.')).toBe(true);
    expect(txt).toContain('1. Open the file\n2. Save it');
    expect(txt).toContain('Region\tTotal\nNorth\ta|b');
  });

  it('refuses a file that is not a .docx', async () => {
    await expect(docxTextEngine.run([new File(['hello'], 'old.docx')], {}, 'txt', ctx)).rejects.toThrow(/not a Word .docx/);
  });
});
