import * as React from 'react';
import { Upload, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePasteFiles } from '@/lib/usePasteFiles';
import { shortcutLabel, useShortcutHints } from '@/features/command/shortcuts';
import { moreOf } from './moreOf';

export interface DropZoneProps {
  onFilesAdded: (files: File[]) => void;
  acceptedExtensions: string[];
  maxFileSizeMB: number;
  multiple?: boolean;
  compact?: boolean;
  className?: string;
  categoryName?: string;
}

export const DropZone: React.FC<DropZoneProps> = ({
  onFilesAdded,
  acceptedExtensions,
  maxFileSizeMB,
  multiple = true,
  compact = false,
  className,
  categoryName = 'files',
}) => {
  const showHints = useShortcutHints();
  const [isDragging, setIsDragging] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  // Hand files on and tell screen reader users what was added.
  const add = (files: File[]): void => {
    const kept = multiple ? files : files.slice(0, 1);
    if (kept.length === 0) return;
    onFilesAdded(kept);
    setAnnouncement(kept.length === 1 ? `Added ${kept[0]?.name ?? 'a file'}` : `Added ${kept.length} files`);
  };

  usePasteFiles(add);

  const acceptString = acceptedExtensions
    .map((ext) => `.${ext.replace(/^\./, '')}`)
    .join(',');

  const handleDragOver = (e: React.DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      add(Array.from(e.dataTransfer.files));
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (e.target.files && e.target.files.length > 0) {
      add(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const triggerSelect = (): void => {
    inputRef.current?.click();
  };

  // Opened by the visible button; kept out of the tab order so it isn't a second stop.
  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      multiple={multiple}
      accept={acceptString}
      onChange={handleFileInput}
      aria-label={`Choose ${categoryName}`}
      tabIndex={-1}
      className="sr-only"
    />
  );
  const liveRegion = (
    <span aria-live="polite" className="sr-only">
      {announcement}
    </span>
  );

  if (compact) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn('relative', className)}
      >
        {fileInput}
        {liveRegion}
        <button
          type="button"
          onClick={triggerSelect}
          className={cn(
            'group flex w-full cursor-pointer items-center justify-center gap-2 rounded-card border border-dashed p-4 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-border-dashed bg-card/60 hover:border-primary/50 hover:bg-card'
          )}
        >
        <Plus className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors stroke-[2]" />
        <span className="text-xs font-medium text-foreground">
          {showHints ? (
            <>
              Drop {moreOf(categoryName)} here or{' '}
              <span className="text-primary underline-offset-2 hover:underline">browse storage</span>
            </>
          ) : (
            <span className="text-primary">Add {moreOf(categoryName)}</span>
          )}
        </span>
        <span className="text-xs text-muted-foreground hidden sm:inline">
          ({acceptedExtensions.length ? `${acceptedExtensions.slice(0, 4).join(', ').toUpperCase()} ` : 'Any file '}up to {maxFileSizeMB}MB)
        </span>
        </button>
      </div>
    );
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'flex flex-col items-center justify-center rounded-card border border-dashed p-8 text-center sm:p-12 transition-colors',
        isDragging
          ? 'border-primary bg-primary/5'
          : 'border-border-dashed bg-card/60 hover:border-primary/50 hover:bg-card',
        className
      )}
    >
      {fileInput}
      {liveRegion}

      <div className="flex h-11 w-11 items-center justify-center rounded-btn bg-primary/10 text-primary">
        <Upload className="h-5 w-5 stroke-[1.75]" />
      </div>

      <p className="mt-3 text-sm font-medium text-foreground">
        {showHints ? `Drag and drop ${categoryName} here` : `Choose ${categoryName} from your device`}
      </p>

      <div className="mt-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={triggerSelect}
          className="text-xs"
        >
          Choose files
        </Button>
      </div>

      <p className="mt-4 text-xs text-muted-foreground">
        Up to {maxFileSizeMB} MB per file • {acceptedExtensions.length ? acceptedExtensions.slice(0, 5).join(', ').toUpperCase() : 'Any file type'}
      </p>
      {showHints && (
        <p className="mt-1 hidden text-[11px] text-muted-foreground sm:block">
          You can also paste files with {shortcutLabel(['mod', 'V'])}
        </p>
      )}
    </div>
  );
};
