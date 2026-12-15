import * as React from 'react';
import { Download, FilePlus2, Loader2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { EngineError } from '@/features/engines/types';
import { fillForm, listFields, type FieldValue, type FormField } from '@/features/engines/pdf/formFill';
import { downloadBlob } from '@/tools/image-editor/render';
import { ContinueWith } from '@/tools/pdf-pages/ContinueWith';
import { pdfFile } from '@/tools/pdf-pages/openPdfIn';
import { baseName, openPreview } from '@/tools/pdf-pages/pdfPages';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { MAX_PDF_MB, pdfBlob, stagePixels, renderAtWidth, useOpenedPdf } from './pdfDoc';
import { PageNav } from './PageNav';

const PREVIEW_WIDTH = 720;
const inputClass =
  'w-full rounded-input border border-input bg-background px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60';

/** "form1[0].Page1[0].FirstName[0]" → "FirstName". Full names stay in the title. */
function shortFieldName(name: string): string {
  const last = name.split('.').pop() ?? name;
  return (
    last
      .replace(/\[\d+\]$/, '')
      .replace(/[_]+/g, ' ')
      .trim() || name
  );
}

function labelsFor(fields: FormField[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const f of fields) counts.set(shortFieldName(f.name), (counts.get(shortFieldName(f.name)) ?? 0) + 1);
  return new Map(
    fields.map((f) => [f.name, (counts.get(shortFieldName(f.name)) ?? 0) > 1 ? f.name : shortFieldName(f.name)]),
  );
}

/** Fill PDF Form: the form's fields beside a live preview of the page. */
export default function FillFormPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const { doc, loading, error, setError, open, close } = useOpenedPdf();
  const [fields, setFields] = React.useState<FormField[]>([]);
  const [xfa, setXfa] = React.useState(false);
  const [values, setValues] = React.useState<Record<string, FieldValue>>({});
  const [page, setPage] = React.useState(1);
  const [flatten, setFlatten] = React.useState(false);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [output, setOutput] = React.useState<File | null>(null);
  const [reading, setReading] = React.useState(false);

  const load = async (file: File): Promise<void> => {
    setSaved(null);
    setReading(true);
    try {
      const opened = await open(file);
      if (!opened) return;
      try {
        const { fields: found, xfa: dynamic } = await listFields(opened.bytes, file.name);
        setFields(found);
        setXfa(dynamic);
        setValues(Object.fromEntries(found.map((f) => [f.name, f.value])));
        setPage((found.find((f) => f.page !== null)?.page ?? 0) + 1);
      } catch (err) {
        setError(err instanceof EngineError ? err.message : `Could not read the form in ${file.name}.`);
        close();
      }
    } finally {
      setReading(false);
    }
  };

  // Live preview: fill a copy (not flattened) a moment after typing stops, and render the current page.
  // A PDF without fields is shown as it is.
  React.useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (fields.length === 0) {
            const canvas = await renderAtWidth(doc.pdf, Math.min(page, doc.pdf.numPages), stagePixels(PREVIEW_WIDTH));
            if (!cancelled) setPreview(canvas.toDataURL('image/png'));
            return;
          }
          const bytes = await fillForm(doc.bytes, values, { flatten: false });
          if (cancelled) return;
          const task = await openPreview(bytes.slice().buffer);
          try {
            const pdf = await task.promise;
            const canvas = await renderAtWidth(pdf, Math.min(page, pdf.numPages), stagePixels(PREVIEW_WIDTH));
            if (!cancelled) setPreview(canvas.toDataURL('image/png'));
          } finally {
            void task.destroy();
          }
        } catch {
          // A value the font can't show: the preview keeps its last look, and Save reports the problem.
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [doc, fields, values, page]);

  const setValue = (name: string, value: FieldValue): void => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setSaved(null);
  };

  const save = async (): Promise<void> => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    try {
      const bytes = await fillForm(doc.bytes, values, { flatten }, doc.file.name);
      const name = `${baseName(doc.file.name)}_filled.pdf`;
      downloadBlob(pdfBlob(bytes), name);
      setOutput(pdfFile(pdfBlob(bytes), name));
      setSaved(name);
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not save the filled form.');
    } finally {
      setBusy(false);
    }
  };

  const startOver = (): void => {
    close();
    setFields([]);
    setValues({});
    setPreview(null);
    setSaved(null);
  };

  const labels = labelsFor(fields);
  const editable = fields.filter((f) => f.kind !== 'button');
  const count = doc?.pdf.numPages ?? 0;

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} />
      {error && <ErrorBanner message={error} />}

      {!doc ? (
        loading || reading ? (
          <div
            role="status"
            className="flex h-64 items-center justify-center gap-3 rounded-card border border-border bg-card text-sm text-muted-foreground"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Reading the form…</span>
          </div>
        ) : (
          <DropZone
            onFilesAdded={(files) => files[0] && void load(files[0])}
            acceptedExtensions={['pdf']}
            maxFileSizeMB={MAX_PDF_MB}
            multiple={false}
            categoryName="a PDF form"
          />
        )
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section
            aria-label="Preview"
            className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium text-foreground" title={doc.file.name}>
                {doc.file.name}
              </p>
              <div className="flex items-center gap-2">
                <PageNav page={page} count={count} onChange={setPage} />
                <Button
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  aria-label="Open a different PDF"
                  title="Open a different PDF"
                  onClick={startOver}
                >
                  <FilePlus2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="flex min-h-64 items-center justify-center rounded-btn bg-muted/50 p-3">
              {preview ? (
                <img
                  src={preview}
                  alt={`Page ${page} with your answers`}
                  className="max-h-[75vh] max-w-full shadow-sm"
                />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Drawing the page" />
              )}
            </div>
          </section>

          <aside className="space-y-4">
            <form
              aria-label="Form fields"
              className="space-y-4 rounded-card border border-border bg-card p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Fields ({editable.length})
              </h2>
              {xfa && (
                <p className="text-xs text-muted-foreground">
                  This PDF also has a dynamic (XFA) form. It is removed on save so every reader shows your answers.
                </p>
              )}
              {editable.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  This PDF has no fillable fields. To type anywhere on a page, use Sign PDF, which can add text and
                  dates.
                </p>
              ) : (
                <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
                  {editable.map((field) => (
                    <FieldInput
                      key={field.name}
                      field={field}
                      label={labels.get(field.name) ?? field.name}
                      value={values[field.name] ?? field.value}
                      onChange={(v) => setValue(field.name, v)}
                      onFocus={() => field.page !== null && setPage(field.page + 1)}
                    />
                  ))}
                </div>
              )}
              {editable.length > 0 && (
                <>
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={flatten}
                      onChange={(e) => setFlatten(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                    />
                    <span>
                      Flatten on save
                      <span className="block text-xs text-muted-foreground">
                        The answers become part of the page and can’t be changed.
                      </span>
                    </span>
                  </label>
                  <Button type="submit" className="w-full gap-1.5" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    Save filled PDF
                  </Button>
                  {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
                  {saved && output && <ContinueWith file={output} from="fill-pdf-form" />}
                </>
              )}
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}

function FieldInput({
  field,
  label,
  value,
  onChange,
  onFocus,
}: {
  field: FormField;
  label: string;
  value: FieldValue;
  onChange: (value: FieldValue) => void;
  onFocus: () => void;
}): React.ReactElement {
  const id = React.useId();
  const disabled = field.readOnly;
  const caption = (
    <span className="text-xs font-medium text-foreground" title={field.name}>
      {label}
      {field.required && (
        <>
          <span aria-hidden className="text-destructive">
            {' '}
            *
          </span>
          <span className="sr-only"> (required)</span>
        </>
      )}
      {field.readOnly && <span className="font-normal text-muted-foreground"> (read only)</span>}
      {field.page !== null && <span className="font-normal text-muted-foreground"> · page {field.page + 1}</span>}
    </span>
  );

  if (field.kind === 'checkbox') {
    return (
      <label className="flex items-center gap-2" onFocus={onFocus}>
        <input
          type="checkbox"
          checked={value === true}
          disabled={disabled}

          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 accent-[var(--primary)]"
        />
        {caption}
      </label>
    );
  }
  if (field.kind === 'radio') {
    return (
      <fieldset className="space-y-1" onFocus={onFocus}>
        <legend>{caption}</legend>
        {field.options.map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="radio"
              name={id}
              value={option}
              checked={value === option}
              disabled={disabled}
              onChange={() => onChange(option)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            {option}
          </label>
        ))}
      </fieldset>
    );
  }
  if (field.kind === 'signature') {
    return (
      <div className="space-y-1">
        {caption}
        <p className="text-xs text-muted-foreground">Signature field: sign it with Sign PDF.</p>
      </div>
    );
  }
  return (
    <label htmlFor={id} className="block space-y-1" onFocus={onFocus}>
      {caption}
      {field.kind === 'dropdown' ? (
        <select
          id={id}
          className={inputClass}
          value={typeof value === 'string' ? value : ''}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">—</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : field.kind === 'list' ? (
        <select
          id={id}
          className={inputClass}
          multiple={field.multiSelect}
          value={field.multiSelect ? (Array.isArray(value) ? value : []) : Array.isArray(value) ? (value[0] ?? '') : ''}
          disabled={disabled}
          onChange={(e) =>
            onChange(
              field.multiSelect
                ? Array.from(e.target.selectedOptions, (o) => o.value)
                : e.target.value
                  ? [e.target.value]
                  : [],
            )
          }
        >
          {!field.multiSelect && <option value="">—</option>}
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : field.multiline ? (
        <textarea
          id={id}
          className={inputClass}
          rows={3}
          value={typeof value === 'string' ? value : ''}
          maxLength={field.maxLength}
          disabled={disabled}

          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          type="text"
          className={inputClass}
          value={typeof value === 'string' ? value : ''}
          maxLength={field.maxLength}
          disabled={disabled}

          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}
