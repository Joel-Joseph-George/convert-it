import * as React from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, Clipboard, FileUp, History, LayoutGrid, Plus, RefreshCw, Server, ShieldCheck, Star, X } from 'lucide-react';
import { PopularToolsStrip } from '@/components/tool/PopularToolsStrip';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePasteFiles } from '@/lib/usePasteFiles';
import { shortcutLabel, useShortcutHints } from '@/features/command/shortcuts';
import { TOOLS, getToolById } from '@/features/registry/tools';
import { categoriesWithTools, inCategory } from '@/features/registry/categories';
import {
  SERVER_FEATURED,
  extensionOf,
  handFilesTo,
  kindOf,
  kindOfAll,
  suggestActions,
  type FileAction,
} from '@/features/home/fileActions';
import { clearRecentTools, useRecentTools } from '@/features/home/recentTools';
import { InstallHint } from '@/features/pwa/InstallHint';
import { useFavoriteTools } from '@/features/home/favoriteTools';
import { TypeCheckNote } from '@/features/home/TypeCheckNote';
import { CATEGORY_ICONS, EDITOR_INTENT_ICONS, toolIcon } from '@/components/tool/toolIcons';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { HOME_META } from '@/features/seo/toolPages';

export const Route = createFileRoute('/')({
  component: HomePage,
});

/** How many suggestions show before "more". */
const SHOWN_ACTIONS = 6;

const KIND_LABEL: Record<string, string> = {
  pdf: 'PDF',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  document: 'Document',
  spreadsheet: 'Spreadsheet',
  data: 'Data',
  text: 'Text',
};

/** Home-page category tiles: every category that has a tool. */
const HOME_CATEGORIES = categoriesWithTools(TOOLS);

const SERVER_IDS = new Set<string>(SERVER_FEATURED);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function describeFiles(files: File[]): string {
  const total = formatBytes(files.reduce((sum, f) => sum + f.size, 0));
  const [first] = files;
  if (files.length === 1 && first) {
    const label = KIND_LABEL[kindOf(first)] ?? (extensionOf(first.name).toUpperCase() || 'File');
    return `${label} · ${total}`;
  }
  const counts = new Map<string, number>();
  for (const f of files) {
    const label = KIND_LABEL[kindOf(f)] ?? 'other';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts].map(([label, n]) => {
    const word = label === 'PDF' ? label : label.toLowerCase();
    return label === 'other' ? `${n} other` : `${n} ${word}${n > 1 ? 's' : ''}`;
  });
  return `${parts.join(', ')} · ${total}`;
}

function HomePage(): React.ReactElement {
  useDocumentTitle(HOME_META.title);
  const navigate = useNavigate();
  const [files, setFiles] = React.useState<File[]>([]);

  const addFiles = React.useCallback((next: File[]) => {
    if (next.length > 0) setFiles((prev) => [...prev, ...next]);
  }, []);
  usePasteFiles(addFiles);

  const open = (action: FileAction): void => {
    const toolId = handFilesTo(action, files);
    void navigate({ to: '/tools/$toolId', params: { toolId } });
  };

  const browserCount = TOOLS.filter((t) => t.engine.kind === 'browser').length;

  return (
    <div className="mx-auto max-w-4xl space-y-12">
      <div className="space-y-4 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
          <span>FREE</span>
          <span>•</span>
          <span>NO ADS</span>
          <span>•</span>
          <span>NO SIGN-UP</span>
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
          Convert any file without uploading it.
        </h1>
        <p className="mx-auto max-w-md text-base text-muted-foreground lg:max-w-lg lg:text-lg">
          PDFs, photos, video, documents and data, processed right in your browser. Your files never leave your
          device.
        </p>
      </div>

      <div className="space-y-3">
        {files.length === 0 ? (
          <UniversalDrop onFiles={addFiles} />
        ) : (
          <DropResult files={files} onAdd={addFiles} onClear={() => setFiles([])} onOpen={open} />
        )}
        {files.length === 0 && (
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-success" />
            {browserCount} of {TOOLS.length} tools never upload your file
          </p>
        )}
        <InstallHint />
      </div>

      <YourTools />

      <PopularToolsStrip />

      <section className="space-y-3">
        <SectionTitle icon={LayoutGrid}>Browse by category</SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {HOME_CATEGORIES.map((cat) => {
            const count = TOOLS.filter((t) => inCategory(t, cat.id) && !SERVER_IDS.has(t.id)).length;
            const Icon = CATEGORY_ICONS[cat.id];
            return (
              <Link
                key={cat.id}
                to="/tools"
                search={{ q: '', category: cat.id }}
                className="flex items-start gap-3 rounded-card border border-border bg-card p-3 transition-colors hover:bg-muted sm:p-4"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-btn bg-primary/10 text-primary">
                  <Icon className="h-4 w-4 stroke-[1.75]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{cat.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{count}</span>
                  </span>
                  <span className="hidden text-xs text-muted-foreground sm:block">{cat.examples}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <SectionTitle icon={Server}>Also available, using our server</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {SERVER_FEATURED.map((id) => {
            const tool = getToolById(id);
            if (!tool) return null;
            const Icon = toolIcon(id);
            return (
              <Link
                key={id}
                to="/tools/$toolId"
                params={{ toolId: id }}
                className="flex items-center gap-3 rounded-card border border-border bg-card p-4 transition-colors hover:bg-muted"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-btn bg-muted text-foreground">
                  <Icon className="h-4 w-4 stroke-[1.75]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">{tool.name}</span>
                  <span className="block text-xs text-muted-foreground">{tool.description}</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                  Server
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="flex flex-col items-start justify-between gap-4 rounded-card border border-border bg-card p-4 sm:flex-row sm:items-center sm:p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span>Private by Architecture</span>
          </div>
          <p className="max-w-md text-xs text-muted-foreground">
            Most tools run on your own device using the browser&apos;s canvas and WebAssembly. Nothing is uploaded,
            and there is nothing to sign up for.
          </p>
        </div>
        <div className="flex w-full items-center gap-2 text-center text-xs sm:w-auto">
          <div className="flex-1 rounded-btn border border-border bg-muted px-3 py-2 sm:flex-initial">
            <div className="font-semibold text-foreground">100%</div>
            <div className="text-[10px] text-muted-foreground">In-Memory</div>
          </div>
          <div className="flex-1 rounded-btn border border-border bg-muted px-3 py-2 sm:flex-initial">
            <div className="font-semibold text-foreground">0 bps</div>
            <div className="text-[10px] text-muted-foreground">Telemetry</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({
  icon: Icon,
  children,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between text-xs">
      <h2 className="flex items-center gap-1.5 font-medium text-foreground">
        <Icon className="h-3.5 w-3.5 text-primary" />
        {children}
      </h2>
      {action}
    </div>
  );
}

function UniversalDrop({ onFiles }: { onFiles: (files: File[]) => void }): React.ReactElement {
  const showHints = useShortcutHints();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        'flex flex-col items-center justify-center rounded-card border border-dashed px-6 py-12 text-center transition-colors sm:py-16',
        isDragging ? 'border-primary bg-primary/5' : 'border-border-dashed bg-card/60 hover:border-primary/50 hover:bg-card'
      )}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="sr-only"
        aria-label="Choose files"
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <div className="flex h-12 w-12 items-center justify-center rounded-btn bg-primary/10 text-primary">
        <FileUp className="h-6 w-6 stroke-[1.75]" />
      </div>
      <p className="mt-4 text-base font-medium text-foreground">
        {showHints ? 'Drop any file to get started' : 'Choose any file to get started'}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        PDF, images, video, audio, Word, Excel, PowerPoint, CSV or JSON
      </p>
      <div className="mt-5 flex items-center gap-2">
        <Button className="gap-2" onClick={() => inputRef.current?.click()}>
          <span>Choose files</span>
          <ArrowRight className="h-4 w-4" />
        </Button>
        {showHints && (
          <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex">
            <Clipboard className="h-3.5 w-3.5" />
            or paste with
            <kbd className="rounded border border-border bg-card px-1 font-mono text-[10px]">{shortcutLabel(['mod', 'V'])}</kbd>
          </span>
        )}
      </div>
    </div>
  );
}

function DropResult({
  files,
  onAdd,
  onClear,
  onOpen,
}: {
  files: File[];
  onAdd: (files: File[]) => void;
  onClear: () => void;
  onOpen: (action: FileAction) => void;
}): React.ReactElement {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [showAll, setShowAll] = React.useState(false);
  const actions = React.useMemo(() => suggestActions(files), [files]);
  const shown = showAll ? actions : actions.slice(0, SHOWN_ACTIONS);
  const many = files.length > 1;
  const kind = kindOfAll(files);
  const first = files[0];

  return (
    <div
      className="overflow-hidden rounded-card border border-border bg-card"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onAdd(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="sr-only"
        aria-label="Add more files"
        onChange={(e) => {
          onAdd(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <div className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5 sm:py-4">
        {!many && first && <FileBadge file={first} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{many ? `${files.length} files` : first?.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{describeFiles(files)}</p>
        </div>
        <Button variant="secondary" size="sm" className="hidden gap-1.5 sm:inline-flex" onClick={() => inputRef.current?.click()}>
          {many ? <Plus className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Add files
        </Button>
        <Button variant="ghost" size="iconSm" aria-label="Clear files" onClick={onClear}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <TypeCheckNote files={files} />

      {many && (
        <ul className="divide-y divide-border border-b border-border px-4 sm:px-5">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-3 py-2 text-sm">
              <FileBadge file={file} small />
              <span className="min-w-0 flex-1 truncate text-foreground">{file.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{formatBytes(file.size)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="p-4 sm:p-5">
        {actions.length > 0 ? (
          <>
            <p className="mb-3 text-sm text-muted-foreground">
              What would you like to do with {many ? 'them' : 'it'}?
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((action, i) => {
                const Icon = (action.intent && EDITOR_INTENT_ICONS[action.intent]) || toolIcon(action.toolId);
                return (
                  <button
                    key={action.key}
                    type="button"
                    onClick={() => onOpen(action)}
                    className={cn(
                      'flex items-start gap-3 rounded-btn border p-3 text-left transition-colors',
                      i === 0 ? 'border-primary/40 bg-primary/5 hover:bg-primary/10' : 'border-border bg-card hover:bg-muted'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-btn',
                        i === 0 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                      )}
                    >
                      <Icon className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">{action.title}</span>
                      <span className="block text-xs leading-snug text-muted-foreground">{action.detail}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {many && kind === 'mixed'
              ? 'No single tool takes all of these files together. Try dropping one kind of file at a time.'
              : "ConvertIt doesn't have a tool for this file type yet."}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-success" />
          {many ? 'These files stay' : 'This file stays'} on your device until you choose a tool
        </span>
        {actions.length > SHOWN_ACTIONS && !showAll ? (
          <button type="button" className="inline-flex items-center gap-1 font-medium text-primary" onClick={() => setShowAll(true)}>
            {actions.length - SHOWN_ACTIONS} more
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : (
          <Link to="/tools" search={{ q: '', category: 'all' }} className="inline-flex items-center gap-1 font-medium text-primary">
            All tools
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}

function FileBadge({ file, small = false }: { file: File; small?: boolean }): React.ReactElement {
  const ext = extensionOf(file.name).toUpperCase().slice(0, 4) || 'FILE';
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md border border-border bg-muted font-mono font-semibold',
        small ? 'h-7 w-7 text-[8px]' : 'h-11 w-9 text-[9px]',
        kindOf(file) === 'pdf' ? 'text-destructive' : 'text-muted-foreground'
      )}
    >
      {ext}
    </span>
  );
}

/** Favorites, then recently used tools. Hidden until there is something to show. */
function YourTools(): React.ReactElement | null {
  const favoriteIds = useFavoriteTools();
  const recentIds = useRecentTools();
  const favorites = new Set(favoriteIds);
  const entries = [
    ...favoriteIds.map((id) => ({ id, starred: true })),
    ...recentIds.filter((id) => !favorites.has(id)).map((id) => ({ id, starred: false })),
  ]
    .map((e) => ({ ...e, tool: getToolById(e.id) }))
    .filter((e): e is typeof e & { tool: NonNullable<typeof e.tool> } => Boolean(e.tool));
  if (entries.length === 0) return null;
  const hasRecent = entries.some((e) => !e.starred);
  return (
    <section aria-label="Your tools" className="space-y-3">
      <SectionTitle
        icon={History}
        action={
          hasRecent ? (
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={clearRecentTools}>
              Clear recent
            </button>
          ) : undefined
        }
      >
        Your tools
      </SectionTitle>
      <div className="flex flex-wrap gap-2">
        {entries.map(({ tool, starred }) => {
          const Icon = starred ? Star : toolIcon(tool.id);
          return (
            <Link
              key={tool.id}
              to="/tools/$toolId"
              params={{ toolId: tool.id }}
              className="inline-flex h-9 items-center gap-2 rounded-btn border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Icon className={cn('h-3.5 w-3.5', starred ? 'fill-current text-primary' : 'text-muted-foreground')} />
              {starred && <span className="sr-only">Favorite: </span>}
              {tool.name}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
