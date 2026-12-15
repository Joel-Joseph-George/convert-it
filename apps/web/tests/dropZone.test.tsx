import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DropZone } from '@/components/tool/DropZone';
import { moreOf } from '@/components/tool/moreOf';

describe('DropZone', () => {
  it('renders standard full-size dropzone with choose files button', () => {
    const handleFiles = vi.fn();
    render(
      <DropZone
        onFilesAdded={handleFiles}
        acceptedExtensions={['mp3', 'wav']}
        maxFileSizeMB={300}
        categoryName="audio files"
      />
    );

    expect(screen.getByText(/drag and drop audio files here/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /choose files/i })).toBeInTheDocument();
    expect(screen.getByText(/up to 300 mb/i)).toBeInTheDocument();
  });

  it('renders compact mode dropzone when compact prop is true', () => {
    render(
      <DropZone
        onFilesAdded={vi.fn()}
        acceptedExtensions={['mp3', 'wav']}
        maxFileSizeMB={300}
        compact={true}
        categoryName="audio files"
      />
    );

    expect(screen.getByText(/drop more audio files here/i)).toBeInTheDocument();
  });

  describe('on a touch-only phone', () => {
    const desktopMatchMedia = window.matchMedia;
    afterEach(() => {
      window.matchMedia = desktopMatchMedia;
    });

    it('says "choose" and hides drag-and-drop and paste hints', () => {
      window.matchMedia = ((query: string) => ({ ...desktopMatchMedia(query), matches: false })) as typeof window.matchMedia;
      const { rerender } = render(
        <DropZone onFilesAdded={vi.fn()} acceptedExtensions={['mp3']} maxFileSizeMB={300} categoryName="audio files" />
      );
      expect(screen.getByText('Choose audio files from your device')).toBeInTheDocument();
      expect(screen.queryByText(/drag and drop/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/paste files/i)).not.toBeInTheDocument();

      rerender(
        <DropZone onFilesAdded={vi.fn()} acceptedExtensions={['mp3']} maxFileSizeMB={300} categoryName="audio files" compact />
      );
      expect(screen.getByText('Add more audio files')).toBeInTheDocument();
      expect(screen.queryByText(/drop more/i)).not.toBeInTheDocument();
    });
  });
});

describe('moreOf', () => {
  it('reads right for one file or many', () => {
    expect(moreOf('a PDF')).toBe('another PDF');
    expect(moreOf('an audio file')).toBe('another audio file');
    expect(moreOf('the first PDF')).toBe('another file');
    expect(moreOf('photos')).toBe('more photos');
  });
});
