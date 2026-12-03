import { describe, expect, it } from 'vitest';
import { kindOf, kindOfAll, matchingTools, suggestActions } from '@/features/home/fileActions';

const file = (name: string, type = ''): File => new File(['x'], name, { type });

describe('kindOf', () => {
  it('uses the extension first, then the MIME type', () => {
    expect(kindOf(file('a.PDF'))).toBe('pdf');
    expect(kindOf(file('photo.heic'))).toBe('image');
    expect(kindOf(file('clip', 'video/mp4'))).toBe('video');
    expect(kindOf(file('mystery.bin'))).toBe('other');
  });

  it('calls a set of different kinds mixed', () => {
    expect(kindOfAll([file('a.pdf'), file('b.pdf')])).toBe('pdf');
    expect(kindOfAll([file('a.pdf'), file('b.png')])).toBe('mixed');
  });
});

describe('suggestActions', () => {
  it('puts compress and edit first for one PDF', () => {
    const ids = suggestActions([file('a.pdf')]).map((a) => a.toolId);
    expect(ids.slice(0, 3)).toEqual(['compress-pdf', 'pdf-editor', 'sign-pdf']);
    expect(ids).not.toContain('chat-pdf');
  });

  it('offers merging for several PDFs but not single-file tools', () => {
    const actions = suggestActions([file('a.pdf'), file('b.pdf')]);
    expect(actions.find((a) => a.toolId === 'pdf-editor')?.title).toBe('Merge into one PDF');
    expect(actions.map((a) => a.toolId)).not.toContain('sign-pdf');
  });

  it('adds the image editor quick starts for one image', () => {
    const actions = suggestActions([file('me.jpg')]);
    expect(actions.slice(2, 5).map((a) => a.intent)).toEqual(['passport', 'crop', 'compress']);
  });

  it('has nothing for unknown files', () => {
    expect(matchingTools([file('mystery.bin')])).toEqual([]);
  });
});
