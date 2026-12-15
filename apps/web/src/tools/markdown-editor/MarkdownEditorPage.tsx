import * as React from 'react';
import { FileDown, FileUp, Trash2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { categoryLabel } from '@/features/registry/categories';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { fileStem, SAMPLE, standaloneHtml, titleOf } from './document';
import './preview.css';

type MarkdownPdfModule = typeof import('@/features/engines/pdf/markdownPdf');

/** The draft is kept in this browser only, so a reload doesn't lose it. */
const DRAFT_KEY = 'convertit_markdown_draft';

const SELECT =
  'h-8 rounded-btn border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

function loadDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? SAMPLE;
  } catch {
    return SAMPLE;
  }
}

function saveDraft(text: string): void {
  try {
    localStorage.setItem(DRAFT_KEY, text);
  } catch {
    // Storage full or blocked: the draft just isn't kept.
  }
}

/** Links in the preview open in a new tab, so a click never navigates away from the draft. */
function previewHtml(mod: MarkdownPdfModule, markdown: string): string {
  const doc = new DOMParser().parseFromString(`<body>${mod.markdownToSafeHtml(markdown)}</body>`, 'text/html');
  for (const a of doc.body.querySelectorAll('a[href]')) {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  }
  return doc.body.innerHTML;
}

export default function MarkdownEditorPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [text, setText] = React.useState(loadDraft);
  const [mod, setMod] = React.useState<MarkdownPdfModule | null>(null);
  const [paper, setPaper] = React.useState<'a4' | 'letter'>('a4');
  const [face, setFace] = React.useState<'sans' | 'serif'>('sans');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [view, setView] = React.useState<'write' | 'preview'>('write');
  const fileInput = React.useRef<HTMLInputElement | null>(null);
  const deferred = React.useDeferredValue(text);

  React.useEffect(() => {
    let live = true;
    import('@/features/engines/pdf/markdownPdf').then(
      (m) => live && setMod(m),
      () => live && setError('The preview could not be loaded. Check your connection and reload the page.'),
    );
    return () => {
      live = false;
    };
  }, []);

  // Saved shortly after typing stops, and at once when the page is hidden or left, so a quick reload keeps it too.
  const latest = React.useRef(text);
  latest.current = text;
  React.useEffect(() => {
    const t = window.setTimeout(() => saveDraft(text), 400);
    return () => window.clearTimeout(t);
  }, [text]);
  React.useEffect(() => {
    const flush = (): void => saveDraft(latest.current);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const html = React.useMemo(() => (mod ? previewHtml(mod, deferred) : ''), [mod, deferred]);
  const title = titleOf(text);
  const stem = fileStem(title);
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  const open = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (file.size > tool.limits.maxFileSizeMB * 1024 * 1024) {
      setError(`"${file.name}" is larger than ${tool.limits.maxFileSizeMB} MB.`);
      return;
    }
    try {
      setText(await file.text());
      setError('');
    } catch {
      setError(`"${file.name}" could not be read.`);
    }
  };

  const saveMarkdown = (): void => downloadBlob(new Blob([text], { type: 'text/markdown' }), `${stem}.md`);
  const saveHtml = (): void => {
    if (!mod) return;
    downloadBlob(new Blob([standaloneHtml(mod.markdownToSafeHtml(text), title)], { type: 'text/html' }), `${stem}.html`);
  };
  const savePdf = async (): Promise<void> => {
    if (!mod) return;
    setBusy(true);
    setError('');
    try {
      const bytes = await mod.markdownToPdf(text, { paper, face });
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${stem}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category={tool.category} categoryLabel={categoryLabel(tool.category)} />

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt"
          className="sr-only"
          tabIndex={-1}
          aria-label="Open a Markdown file"
          onChange={(e) => {
            void open(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button variant="secondary" size="sm" className="gap-1.5" onClick={() => fileInput.current?.click()}>
          <FileUp className="h-3.5 w-3.5" />
          Open file
        </Button>
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setText('')} disabled={!text}>
          <Trash2 className="h-3.5 w-3.5" />
          Clear
        </Button>
        <span className="mx-1 hidden h-5 w-px bg-border sm:inline-block" aria-hidden />
        <Button size="sm" variant="secondary" className="gap-1.5" onClick={saveMarkdown} disabled={!text.trim()}>
          <FileDown className="h-3.5 w-3.5" />
          Save .md
        </Button>
        <Button size="sm" variant="secondary" className="gap-1.5" onClick={saveHtml} disabled={!text.trim() || !mod}>
          <FileDown className="h-3.5 w-3.5" />
          Save HTML
        </Button>
        <Button size="sm" className="gap-1.5" onClick={() => void savePdf()} disabled={!text.trim() || !mod || busy}>
          <FileDown className="h-3.5 w-3.5" />
          {busy ? 'Making PDF…' : 'Save PDF'}
        </Button>
        <label htmlFor="md-paper" className="sr-only">
          Paper size
        </label>
        <select id="md-paper" value={paper} onChange={(e) => setPaper(e.target.value as 'a4' | 'letter')} className={SELECT}>
          <option value="a4">A4</option>
          <option value="letter">US Letter</option>
        </select>
        <label htmlFor="md-face" className="sr-only">
          Typeface
        </label>
        <select id="md-face" value={face} onChange={(e) => setFace(e.target.value as 'sans' | 'serif')} className={SELECT}>
          <option value="sans">Sans serif</option>
          <option value="serif">Serif</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* On narrow screens the two panes take turns. */}
      <div className="flex gap-2 lg:hidden" role="group" aria-label="Show">
        {(['write', 'preview'] as const).map((v) => (
          <Button key={v} size="sm" variant={view === v ? 'default' : 'secondary'} aria-pressed={view === v} onClick={() => setView(v)}>
            {v === 'write' ? 'Write' : 'Preview'}
          </Button>
        ))}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className={cn('min-w-0 space-y-2', view !== 'write' && 'hidden lg:block')}>
          <div className="flex items-baseline justify-between text-xs">
            <label htmlFor="md-editor" className="font-medium text-foreground">
              Markdown
            </label>
            <span className="text-muted-foreground">{words} words · saved in this browser</span>
          </div>
          <textarea
            id="md-editor"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck
            placeholder="# Start writing…"
            className="block min-h-[24rem] w-full resize-y rounded-card border border-border bg-card p-3 font-mono text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring lg:min-h-[36rem]"
          />
        </div>
        <section aria-label="Preview" className={cn('min-w-0 space-y-2', view !== 'preview' && 'hidden lg:block')}>
          <h2 className="text-xs font-medium text-foreground">Preview</h2>
          <div
            className="md-preview min-h-[24rem] overflow-auto rounded-card border border-border bg-card p-5 text-sm leading-relaxed text-foreground lg:min-h-[36rem]"
            // markdownToSafeHtml removes scripts, event handlers, styles and remote images.
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </section>
      </div>

      <p className="text-xs text-muted-foreground">
        GitHub-flavoured Markdown. Pictures from the web are shown as their description, so nothing is fetched; your draft is kept only in
        this browser.
      </p>
    </div>
  );
}
