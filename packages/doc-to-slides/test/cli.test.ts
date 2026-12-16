import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/policy.docx', import.meta.url));
let dir = '';

// The command-line tool is tested as it ships: built to dist and run with node.
beforeAll(async () => {
  await run('npm', ['run', 'build'], { cwd: root });
  dir = await mkdtemp(join(tmpdir(), 'doc-to-slides-'));
}, 120_000);
afterAll(() => rm(dir, { recursive: true, force: true }));

const cli = (...args: string[]) => run('node', [join(root, 'dist/cli.js'), ...args]);

describe('doc-to-slides command', () => {
  it('writes a .pptx', async () => {
    const out = join(dir, 'deck.pptx');
    const { stdout } = await cli(fixture, '-o', out, '--theme', 'warm', '--points', '3');
    expect(stdout).toContain('Wrote');
    expect((await stat(out)).size).toBeGreaterThan(10_000);
    expect((await readFile(out)).subarray(0, 2).toString()).toBe('PK');
  });

  it('prints the outline as JSON, all of it, through a pipe', async () => {
    const { stdout } = await cli(fixture, '--outline');
    const outline = JSON.parse(stdout) as { title: string; slides: unknown[] };
    expect(outline.title).toBe('Remote Work Policy');
    expect(outline.slides.length).toBe(7);
  });

  it('explains bad input and exits with an error', async () => {
    await expect(cli(join(root, 'package.json'))).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('Is it a Word .docx document?') });
    await expect(cli(fixture, '--theme', 'pink')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('light, dark or warm') });
    await expect(cli()).rejects.toMatchObject({ code: 2 });
  });
});
