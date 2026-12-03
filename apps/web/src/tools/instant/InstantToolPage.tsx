import * as React from 'react';
import { Check, Copy, Download, FileUp, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { OptionsPanel } from '@/components/tool/OptionsPanel';
import { Button } from '@/components/ui/button';
import { usePasteFiles } from '@/lib/usePasteFiles';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { INSTANT_TOOLS } from './index';
import { takeInstantHandoff } from './handoff';
import type { InstantOptions, InstantOutput, InstantTool } from './types';

const CATEGORY_LABELS: Partial<Record<ToolDefinition['category'], string>> = {
  text: 'Text',
  data: 'Data',
  image: 'Image',
  pdf: 'PDF',
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

function defaults(tool: ToolDefinition): InstantOptions {
  return Object.fromEntries(tool.options.map((o) => [o.id, o.default]));
}

/**
 * The page for every instant tool: a text box (type, paste or open a file),
 * the tool's options, and results that update as you go.
 */
export default function InstantToolPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [text, setText] = React.useState('');
  const [fileName, setFileName] = React.useState<string | undefined>();
  const [options, setOptions] = React.useState<InstantOptions>(() => defaults(tool));
  const [engine, setEngine] = React.useState<InstantTool | null>(null);
  const [outputs, setOutputs] = React.useState<InstantOutput[]>([]);
  const [error, setError] = React.useState('');
  const [dragging, setDragging] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement | null>(null);
  // Typing stays responsive on long texts: results follow a moment behind.
  const deferredText = React.useDeferredValue(text);

  React.useEffect(() => {
    let live = true;
    const load = INSTANT_TOOLS[tool.id];
    if (!load) {
      setError(`"${tool.name}" isn't available.`);
      return;
    }
    load().then(
      (loaded) => live && setEngine(loaded),
      () => live && setError('This tool could not be loaded. Check your connection and reload the page.'),
    );
    return () => {
      live = false;
    };
  }, [tool]);

  React.useEffect(() => {
    if (!engine) return;
    let live = true;
    Promise.resolve()
      .then(() => engine.run({ text: deferredText, fileName }, options))
      .then(
        (result) => {
          if (!live) return;
          setOutputs(result);
          setError('');
        },
        (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      live = false;
    };
  }, [engine, deferredText, fileName, options]);

  const openFile = React.useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (!tool.inputs.extensions.includes(extensionOf(file.name))) {
        setError(`${tool.name} opens ${tool.inputs.extensions.map((e) => `.${e}`).join(', ')} files.`);
        return;
      }
      if (file.size > tool.limits.maxFileSizeMB * 1024 * 1024) {
        setError(`"${file.name}" is larger than ${tool.limits.maxFileSizeMB} MB.`);
        return;
      }
      try {
        setText(await file.text());
        setFileName(file.name);
        setError('');
      } catch {
        setError(`"${file.name}" could not be read.`);
      }
    },
    [tool],
  );

  React.useEffect(() => {
    const handed = takeInstantHandoff(tool.id);
    if (handed) void openFile(handed);
  }, [tool.id, openFile]);

  usePasteFiles((files) => void openFile(files[0]));

  const accept = tool.inputs.extensions.map((e) => `.${e}`).join(',');

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader
        title={tool.name}
        description={tool.description}
        category={tool.category}
        categoryLabel={CATEGORY_LABELS[tool.category] ?? tool.category}
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5 text-xs">
              <label htmlFor="instant-input" className="font-medium text-foreground">
                Text
              </label>
              {fileName && <span className="truncate text-muted-foreground">from {fileName}</span>}
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInput}
                type="file"
                accept={accept}
                className="sr-only"
                tabIndex={-1}
                aria-label="Open a file"
                onChange={(e) => {
                  void openFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Button variant="secondary" size="sm" className="gap-1.5" onClick={() => fileInput.current?.click()}>
                <FileUp className="h-3.5 w-3.5" />
                Open file
              </Button>
              {text && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setText('');
                    setFileName(undefined);
                    setError('');
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </div>
          </div>
          <textarea
            id="instant-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tool.instant?.placeholder}
            spellCheck={false}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              if (e.dataTransfer.files.length === 0) return;
              e.preventDefault();
              setDragging(false);
              void openFile(e.dataTransfer.files[0]);
            }}
            className={cn(
              'block min-h-[18rem] w-full resize-y rounded-card border bg-card p-3 font-mono text-sm leading-relaxed text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring lg:min-h-[24rem]',
              dragging ? 'border-primary bg-primary/5' : 'border-border',
            )}
          />
          <p className="text-[11px] text-muted-foreground">
            Drop or paste a {tool.inputs.extensions.slice(0, 3).map((e) => `.${e}`).join(', ')} file here, up to{' '}
            {tool.limits.maxFileSizeMB} MB. Nothing leaves your device.
          </p>
        </section>

        <aside aria-label="Results" className="min-w-0 space-y-4">
          {tool.options.length > 0 && (
            <OptionsPanel
              options={tool.options}
              values={options}
              onChange={(id, value) => setOptions((prev) => ({ ...prev, [id]: value }))}
              idPrefix="instant"
            />
          )}
          {error && <ErrorBanner message={error} />}
          {outputs.length === 0 && !error && (
            <p className="rounded-card border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
              {engine ? 'Results appear here as you type.' : 'Loading…'}
            </p>
          )}
          {outputs.map((output, i) =>
            output.kind === 'stats' ? (
              <StatsGrid key={i} items={output.items} />
            ) : (
              <TextResult key={`${output.label}-${i}`} output={output} />
            ),
          )}
        </aside>
      </div>
    </div>
  );
}

function StatsGrid({ items }: { items: { label: string; value: string }[] }): React.ReactElement {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-card px-3 py-3">
          <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function TextResult({ output }: { output: Extract<InstantOutput, { kind: 'text' }> }): React.ReactElement {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(output.text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const download = (): void => {
    if (!output.filename) return;
    const url = URL.createObjectURL(new Blob([output.text], { type: output.mime ?? 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = output.filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section aria-label={output.label} className="rounded-card border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h2 className="text-xs font-medium text-foreground">{output.label}</h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2" onClick={() => void copy()} aria-label={`Copy ${output.label}`}>
            {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </Button>
          {output.filename && (
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2" onClick={download} aria-label={`Download ${output.label}`}>
              <Download className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-foreground">
        {output.text}
      </pre>
    </section>
  );
}
