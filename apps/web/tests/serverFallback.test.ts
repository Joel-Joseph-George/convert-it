import { afterEach, describe, expect, it, vi } from 'vitest';
import * as engines from '@/features/engines/registry';
import * as server from '@/features/server/serverConversion';
import { getToolById, TOOLS } from '@/features/registry/tools';
import { needsServerFallback, runWorkflow } from '@/features/workflows/conversion';

const result = (filename: string) => ({ filename, blob: new Blob(['%PDF']), mime: 'application/pdf', sizeBytes: 4 });

describe('old Office formats go to the server', () => {
  afterEach(() => vi.restoreAllMocks());

  it('marks only .doc and .ppt for the server', () => {
    const word = getToolById('word-to-pdf');
    const slides = getToolById('powerpoint-to-pdf');
    if (!word || !slides) throw new Error('tools missing');
    expect(needsServerFallback(word, new File([''], 'old.DOC'))).toBe(true);
    expect(needsServerFallback(word, new File([''], 'new.docx'))).toBe(false);
    expect(needsServerFallback(slides, new File([''], 'deck.ppt'))).toBe(true);
    expect(needsServerFallback(slides, new File([''], 'deck.pptx'))).toBe(false);
  });

  it('still counts these as browser tools', () => {
    expect(getToolById('word-to-pdf')?.engine.kind).toBe('browser');
    expect(TOOLS.filter((t) => t.engine.kind === 'server').map((t) => t.id).sort()).toEqual(['chat-pdf', 'youtube']);
  });

  it('uploads the .doc and converts the .docx locally in one run', async () => {
    const local = vi.spyOn(engines, 'runConversion').mockResolvedValue([result('new.pdf')]);
    const remote = vi.spyOn(server, 'runServerConversion').mockResolvedValue(result('old.pdf'));
    const outputs = await runWorkflow(
      [{ toolId: 'word-to-pdf', format: 'pdf', options: {} }],
      [new File(['x'], 'new.docx'), new File(['x'], 'old.doc')],
      { onProgress: () => undefined }
    );
    expect(outputs.map((o) => o.filename)).toEqual(['new.pdf', 'old.pdf']);
    expect(local).toHaveBeenCalledTimes(1);
    expect(local.mock.calls[0]?.[1].map((f) => f.name)).toEqual(['new.docx']);
    expect(remote).toHaveBeenCalledTimes(1);
    expect(remote.mock.calls[0]?.[0]).toBe('word-to-pdf');
    expect(remote.mock.calls[0]?.[1].name).toBe('old.doc');
  });
});
