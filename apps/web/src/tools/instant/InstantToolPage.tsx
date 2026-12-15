import * as React from 'react';
import { FileUp, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { categoryLabel } from '@/features/registry/categories';
import { OptionsPanel } from '@/components/tool/OptionsPanel';
import { DropZone } from '@/components/tool/DropZone';
import { Button } from '@/components/ui/button';
import { usePasteFiles } from '@/lib/usePasteFiles';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { INSTANT_TOOLS } from './index';
import { takeInstantHandoff } from './handoff';
import { formatBytes, type InstantOptions, type InstantOutput, type InstantTool } from './types';
import { InstantResult } from './results';
import { useFinePointer } from '@/lib/device';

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
  const finePointer = useFinePointer();
  const mode = tool.instant?.input ?? 'text';
  const takesFiles = mode === 'files' || mode === 'text-or-files';
  const [firstLabel, secondLabel] = tool.instant?.labels ?? ['Text'];
  const [text, setText] = React.useState('');
  const [text2, setText2] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [fileName, setFileName] = React.useState<string | undefined>();
  const [options, setOptions] = React.useState<InstantOptions>(() => defaults(tool));
  const [engine, setEngine] = React.useState<InstantTool | null>(null);
  const [outputs, setOutputs] = React.useState<InstantOutput[]>([]);
  const [error, setError] = React.useState('');
  // Typing stays responsive on long texts: results follow a moment behind.
  const deferredText = React.useDeferredValue(text);
  const deferredText2 = React.useDeferredValue(text2);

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
      .then(() =>
        engine.run(
          {
            text: deferredText,
            fileName,
            ...(mode === 'text-pair' ? { text2: deferredText2 } : {}),
            ...(takesFiles ? { files } : {}),
          },
          options,
        ),
      )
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
  }, [engine, deferredText, deferredText2, files, fileName, options, mode, takesFiles]);

  const openFile = React.useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (tool.inputs.extensions.length > 0 && !tool.inputs.extensions.includes(extensionOf(file.name))) {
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

  const addFiles = React.useCallback(
    (added: File[]) => {
      const maxBytes = tool.limits.maxFileSizeMB * 1024 * 1024;
      const allowed = tool.inputs.extensions;
      const ok = added.filter(
        (f) => f.size <= maxBytes && (allowed.length === 0 || allowed.includes(extensionOf(f.name))),
      );
      if (ok.length < added.length) {
        setError(
          `Some files were skipped: ${tool.name} takes ${allowed.length ? allowed.map((e) => `.${e}`).join(', ') + ' files ' : 'files '}up to ${tool.limits.maxFileSizeMB} MB.`,
        );
      } else {
        setError('');
      }
      if (ok.length === 0) return;
      const max = tool.inputs.multiple ? (tool.inputs.maxFiles ?? 50) : 1;
      setFiles((prev) => (tool.inputs.multiple ? [...prev, ...ok] : ok).slice(0, max));
    },
    [tool],
  );

  React.useEffect(() => {
    const handed = takeInstantHandoff(tool.id);
    if (!handed) return;
    if (takesFiles) addFiles([handed]);
    else void openFile(handed);
  }, [tool.id, openFile, addFiles, takesFiles]);

  // In files modes the drop zone handles pasted files itself.
  usePasteFiles((pasted) => void openFile(pasted[0]), !takesFiles && mode !== 'options');

  const accept = tool.inputs.extensions.map((e) => `.${e}`).join(',');
  const optionsPanel = tool.options.length > 0 && (
    <OptionsPanel
      options={tool.options}
      values={options}
      onChange={(id, value) => setOptions((prev) => ({ ...prev, [id]: value }))}
      idPrefix="instant"
    />
  );

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader
        toolId={tool.id}
        title={tool.name}
        description={tool.description}
        category={tool.category}
        categoryLabel={categoryLabel(tool.category)}
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="min-w-0 space-y-3">
          {mode === 'options' && optionsPanel}
          {mode !== 'files' && mode !== 'options' && (
            <TextInput
              id="instant-input"
              label={firstLabel}
              value={text}
              onChange={setText}
              placeholder={tool.instant?.placeholder}
              fileName={fileName}
              accept={accept}
              onOpenFile={(f) => void openFile(f)}
              onClear={() => {
                setText('');
                setFileName(undefined);
                setError('');
              }}
              hint={
                mode === 'text-pair'
                  ? undefined
                  : `${finePointer ? 'Drop or paste' : 'Choose'} a ${tool.inputs.extensions.length ? `${tool.inputs.extensions.slice(0, 3).map((e) => `.${e}`).join(', ')} ` : ''}file here, up to ${tool.limits.maxFileSizeMB} MB. Nothing leaves your device.`
              }
              tall={mode === 'text'}
            />
          )}
          {mode === 'text-pair' && (
            <TextInput
              id="instant-input-2"
              label={secondLabel ?? 'Second text'}
              value={text2}
              onChange={setText2}
              placeholder={tool.instant?.secondPlaceholder}
              accept={accept}
              onOpenFile={async (f) => {
                if (f) setText2(await f.text());
              }}
              onClear={() => setText2('')}
            />
          )}
          {takesFiles && (
            <div className="space-y-2">
              {mode === 'text-or-files' && <p className="text-xs text-muted-foreground">Or use files instead:</p>}
              <DropZone
                onFilesAdded={addFiles}
                acceptedExtensions={tool.inputs.extensions}
                maxFileSizeMB={tool.limits.maxFileSizeMB}
                multiple={tool.inputs.multiple}
                compact={files.length > 0 || mode === 'text-or-files'}
                categoryName={tool.inputs.multiple ? 'files' : 'a file'}
              />
              {files.length > 0 && (
                <ul aria-label="Chosen files" className="divide-y divide-border rounded-card border border-border bg-card text-xs">
                  {files.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="min-w-0 truncate text-foreground">{f.name}</span>
                      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                        {formatBytes(f.size)}
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                          className="rounded p-0.5 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <aside aria-label="Results" className="min-w-0 space-y-4">
          {mode !== 'options' && optionsPanel}
          {error && <ErrorBanner message={error} />}
          {outputs.length === 0 && !error && (
            <p className="rounded-card border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
              {!engine ? 'Loading…' : mode === 'files' ? 'Results appear here when you add files.' : mode === 'options' ? 'Results appear here when you pick a value.' : 'Results appear here as you type.'}
            </p>
          )}
          <div aria-live="polite" className="space-y-4">
            {outputs.map((output, i) => (
              <InstantResult key={`${output.kind}-${'label' in output ? output.label : ''}-${i}`} output={output} />
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

function TextInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  fileName,
  accept,
  onOpenFile,
  onClear,
  hint,
  tall = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  fileName?: string;
  accept: string;
  onOpenFile: (file: File | undefined) => void;
  onClear: () => void;
  hint?: string;
  tall?: boolean;
}): React.ReactElement {
  const fileInput = React.useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = React.useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5 text-xs">
          <label htmlFor={id} className="font-medium text-foreground">
            {label}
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
            aria-label={`Open a file for ${label}`}
            onChange={(e) => {
              onOpenFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button variant="secondary" size="sm" className="gap-1.5" onClick={() => fileInput.current?.click()}>
            <FileUp className="h-3.5 w-3.5" />
            Open file
          </Button>
          {value && (
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={onClear}>
              <X className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </div>
      </div>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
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
          onOpenFile(e.dataTransfer.files[0]);
        }}
        className={cn(
          'block w-full resize-y rounded-card border bg-card p-3 font-mono text-sm leading-relaxed text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring',
          tall ? 'min-h-[18rem] lg:min-h-[24rem]' : 'min-h-[10rem] lg:min-h-[12rem]',
          dragging ? 'border-primary bg-primary/5' : 'border-border',
        )}
      />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
