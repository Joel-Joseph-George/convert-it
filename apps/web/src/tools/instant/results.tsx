import * as React from 'react';
import { Check, ChevronRight, Copy, Download, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatBytes, type InstantOutput } from './types';

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function copyWithTextarea(text: string): boolean {
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  field.setSelectionRange(0, text.length);
  let ok: boolean;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  field.remove();
  return ok;
}

function useCopied(): [boolean, (text: string) => Promise<void>] {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard API missing or blocked (older iOS, embedded browsers): copy through a hidden field.
      setCopied(copyWithTextarea(text));
    }
  };
  return [copied, copy];
}

function Panel({
  label,
  actions,
  children,
}: {
  label: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section aria-label={label} className="rounded-card border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h2 className="truncate text-xs font-medium text-foreground">{label}</h2>
        <div className="flex shrink-0 items-center gap-1">{actions}</div>
      </div>
      {children}
    </section>
  );
}

function DownloadButton({ label, onClick }: { label: string; onClick: () => void }): React.ReactElement {
  return (
    <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2" onClick={onClick} aria-label={`Download ${label}`}>
      <Download className="h-3.5 w-3.5" />
    </Button>
  );
}

function CopyButton({ label, text }: { label: string; text: string }): React.ReactElement {
  const [copied, copy] = useCopied();
  return (
    <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2" onClick={() => void copy(text)} aria-label={`Copy ${label}`}>
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? 'Copied' : 'Copy'}</span>
    </Button>
  );
}

function TextResult({ output }: { output: Extract<InstantOutput, { kind: 'text' }> }): React.ReactElement {
  return (
    <Panel
      label={output.label}
      actions={
        <>
          <CopyButton label={output.label} text={output.text} />
          {output.filename && (
            <DownloadButton
              label={output.label}
              onClick={() => saveBlob(new Blob([output.text], { type: output.mime ?? 'text/plain' }), output.filename as string)}
            />
          )}
        </>
      }
    >
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-foreground">
        {output.text}
      </pre>
    </Panel>
  );
}

function StatsGrid({ items }: { items: { label: string; value: string }[] }): React.ReactElement {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-card px-3 py-3">
          <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 break-all font-mono text-lg font-semibold tabular-nums text-foreground">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FileResult({ output }: { output: Extract<InstantOutput, { kind: 'file' }> }): React.ReactElement {
  return (
    <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-card px-3 py-2.5">
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-foreground">{output.filename}</div>
        <div className="text-xs text-muted-foreground">
          {output.label} · {formatBytes(output.blob.size)}
          {output.detail ? ` · ${output.detail}` : ''}
        </div>
      </div>
      <Button
        size="sm"
        className="shrink-0 gap-1.5"
        aria-label={`Download ${output.filename}`}
        onClick={() => saveBlob(output.blob, output.filename)}
      >
        <Download className="h-3.5 w-3.5" />
        Download
      </Button>
    </div>
  );
}

function ImageResult({ output }: { output: Extract<InstantOutput, { kind: 'image' }> }): React.ReactElement {
  const [url, setUrl] = React.useState('');
  React.useEffect(() => {
    const next = URL.createObjectURL(output.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [output.blob]);
  return (
    <Panel label={output.label} actions={<DownloadButton label={output.label} onClick={() => saveBlob(output.blob, output.filename)} />}>
      <div className="flex justify-center bg-muted/40 p-4">
        {url && <img src={url} alt={output.alt} className="max-h-72 max-w-full object-contain" />}
      </div>
    </Panel>
  );
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function TableResult({ output }: { output: Extract<InstantOutput, { kind: 'table' }> }): React.ReactElement {
  const csv = (): string => [output.columns, ...output.rows].map((r) => r.map(csvCell).join(',')).join('\n');
  return (
    <Panel
      label={output.label}
      actions={
        output.filename ? (
          <DownloadButton label={output.label} onClick={() => saveBlob(new Blob([csv()], { type: 'text/csv' }), output.filename as string)} />
        ) : undefined
      }
    >
      {/* Focusable so keyboard users can scroll a long table. */}
      <div className="max-h-96 overflow-auto" tabIndex={0}>
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {output.columns.map((c, i) => (
                // Columns can repeat (a CSV with two "Name" headers), so the index is the key.
                <th key={i} scope="col" className="px-3 py-1.5 font-medium text-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {output.rows.map((row, i) => (
              <tr key={i} className="border-t border-border">
                {row.map((cell, j) => (
                  <td key={j} className="break-all px-3 py-1.5 font-mono text-foreground">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function DiffResult({ output }: { output: Extract<InstantOutput, { kind: 'diff' }> }): React.ReactElement {
  const added = output.parts.filter((p) => p.added).length;
  const removed = output.parts.filter((p) => p.removed).length;
  return (
    <Panel label={output.label} actions={<span className="text-[11px] text-muted-foreground">{added} added · {removed} removed</span>}>
      <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-foreground">
        {output.parts.map((part, i) =>
          part.added ? (
            <ins key={i} className="bg-success/15 text-foreground no-underline decoration-success">
              <span className="sr-only">[added: </span>
              {part.value}
              <span className="sr-only">]</span>
            </ins>
          ) : part.removed ? (
            <del key={i} className="bg-destructive/15 text-foreground decoration-destructive">
              <span className="sr-only">[removed: </span>
              {part.value}
              <span className="sr-only">]</span>
            </del>
          ) : (
            <span key={i}>{part.value}</span>
          ),
        )}
      </pre>
    </Panel>
  );
}

function TreeNode({ name, value, depth }: { name: string | null; value: unknown; depth: number }): React.ReactElement {
  const isObject = value !== null && typeof value === 'object';
  const [open, setOpen] = React.useState(depth < 2);
  const label = name === null ? null : <span className="text-primary">{name}</span>;
  if (!isObject) {
    const shown = typeof value === 'string' ? JSON.stringify(value) : String(value);
    return (
      <li className="py-0.5">
        {label}
        {label && ': '}
        <span className={cn(typeof value === 'string' ? 'text-success' : 'text-foreground')}>{shown}</span>
      </li>
    );
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value as object);
  const summary = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <li className="py-0.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
        {label ?? <span className="text-muted-foreground">root</span>}
        <span className="text-muted-foreground">{summary}</span>
      </button>
      {open && (
        <ul className="ml-4 border-l border-border pl-3">
          {entries.map(([k, v]) => (
            <TreeNode key={k} name={k} value={v} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function TreeResult({ output }: { output: Extract<InstantOutput, { kind: 'tree' }> }): React.ReactElement {
  return (
    <Panel label={output.label}>
      <ul className="max-h-96 overflow-auto px-3 py-2 font-mono text-xs" tabIndex={0}>
        <TreeNode name={null} value={output.value} depth={0} />
      </ul>
    </Panel>
  );
}

function MessageResult({ output }: { output: Extract<InstantOutput, { kind: 'message' }> }): React.ReactElement {
  return (
    <p
      role={output.tone === 'error' ? 'alert' : undefined}
      className={cn(
        'rounded-card border px-3 py-2 text-sm',
        output.tone === 'error' && 'border-destructive/30 bg-destructive/5 text-destructive',
        output.tone === 'ok' && 'border-success/30 bg-success/5 text-foreground',
        output.tone === 'info' && 'border-border bg-muted/40 text-muted-foreground',
      )}
    >
      {output.text}
    </p>
  );
}

function LinkResult({ output }: { output: Extract<InstantOutput, { kind: 'link' }> }): React.ReactElement | null {
  if (!/^https:\/\//i.test(output.href)) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-card px-3 py-2.5">
      <span className="min-w-0 truncate text-xs text-muted-foreground">{output.label}</span>
      <a
        href={output.href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {output.text}
        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  );
}

function SwatchCopy({ label, text }: { label: string; text: string }): React.ReactElement {
  const [copied, copy] = useCopied();
  return (
    <button
      type="button"
      onClick={() => void copy(text)}
      aria-label={`Copy ${label} ${text}`}
      className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {text}
      {copied ? <Check className="h-3 w-3 text-success" aria-hidden /> : <Copy className="h-3 w-3 text-muted-foreground" aria-hidden />}
    </button>
  );
}

function PaletteResult({ output }: { output: Extract<InstantOutput, { kind: 'palette' }> }): React.ReactElement {
  return (
    <Panel label={output.label}>
      <ul className="divide-y divide-border">
        {output.colors.map((c, i) => (
          <li key={`${c.hex}-${i}`} className="flex items-center gap-3 px-3 py-2">
            <span
              aria-hidden
              className="h-9 w-9 shrink-0 rounded-btn border border-border"
              style={{ backgroundColor: c.hex }}
            />
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
              <SwatchCopy label="hex" text={c.hex} />
              <SwatchCopy label="RGB" text={c.rgb} />
            </div>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{c.share < 0.01 ? '<1' : Math.round(c.share * 100)}%</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** A see-through colour shows over a checkerboard. */
const CHECKER = 'repeating-conic-gradient(#d4d4d8 0% 25%, #ffffff 0% 50%) 50% / 12px 12px';

function ColorResult({ output }: { output: Extract<InstantOutput, { kind: 'color' }> }): React.ReactElement {
  return (
    <Panel label={output.label}>
      <div className="space-y-3 p-3">
        <div aria-hidden className="h-16 overflow-hidden rounded-btn border border-border" style={{ background: CHECKER }}>
          <div className="h-full w-full" style={{ backgroundColor: output.color }} data-testid="color-swatch" />
        </div>
        {output.sample && (
          <p
            className="rounded-btn border border-border px-3 py-2 text-sm"
            style={{ color: output.color, backgroundColor: output.sample.background }}
            data-testid="contrast-sample"
          >
            The quick brown fox jumps over the lazy dog. <span className="text-lg font-semibold">Large text</span>
          </p>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
          {output.values.map(([name, value]) => (
            <React.Fragment key={name}>
              <dt className="text-[11px] text-muted-foreground">{name}</dt>
              <dd className="min-w-0 truncate">
                <SwatchCopy label={name} text={value} />
              </dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
    </Panel>
  );
}

/** Renders one result of a simple tool, whatever its kind. */
export function InstantResult({ output }: { output: InstantOutput }): React.ReactElement {
  switch (output.kind) {
    case 'text':
      return <TextResult output={output} />;
    case 'stats':
      return <StatsGrid items={output.items} />;
    case 'file':
      return <FileResult output={output} />;
    case 'image':
      return <ImageResult output={output} />;
    case 'table':
      return <TableResult output={output} />;
    case 'diff':
      return <DiffResult output={output} />;
    case 'tree':
      return <TreeResult output={output} />;
    case 'message':
      return <MessageResult output={output} />;
    case 'link':
      return <LinkResult output={output} />;
    case 'palette':
      return <PaletteResult output={output} />;
    case 'color':
      return <ColorResult output={output} />;
  }
}
