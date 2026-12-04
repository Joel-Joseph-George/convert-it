import * as React from 'react';
import { Download, ImagePlus, Loader2, Plus, Trash2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { decodeImage, downloadBlob, formatBytes, ImageDecodeError } from '@/tools/image-editor/render';
import { encodeCanvas, type RasterFormat } from '@/features/engines/image/canvas';
import { applyRedactions } from './apply';
import { defaultArea, EFFECT_LABELS, originalFormat, type Rect, type RedactArea, type RedactEffect } from './geometry';
import { RedactStage } from './RedactStage';

const ACCEPTED = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif', 'gif', 'bmp'];
const MAX_FILE_MB = 50;
const EFFECTS: RedactEffect[] = ['blur', 'pixelate', 'black'];
const FORMATS: { value: RasterFormat; label: string }[] = [
  { value: 'jpg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WebP' },
];

function baseName(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name || 'image';
}

const selectClass =
  'h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

/** Redact image: draw boxes over faces, plates or text, then blur, pixelate or black them out. */
export default function RedactPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [fileName, setFileName] = React.useState('');
  const [source, setSource] = React.useState<HTMLCanvasElement | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [areas, setAreas] = React.useState<RedactArea[]>([]);
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [effect, setEffect] = React.useState<RedactEffect>('blur');
  const [format, setFormat] = React.useState<RasterFormat>('jpg');
  const [busy, setBusy] = React.useState(false);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const nextId = React.useRef(1);
  const areaRefs = React.useRef(new Map<number, HTMLDivElement>());
  const addButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const changeInputRef = React.useRef<HTMLInputElement | null>(null);
  const focusAfterRender = React.useRef<number | null>(null);

  React.useEffect(() => {
    const id = focusAfterRender.current;
    if (id === null) return;
    focusAfterRender.current = null;
    areaRefs.current.get(id)?.focus();
  }, [areas]);

  const loadFile = React.useCallback(async (file: File) => {
    setLoading(true);
    setError(null);
    setSaved(null);
    try {
      if (file.size > MAX_FILE_MB * 1024 * 1024) throw new ImageDecodeError(`This photo is larger than ${MAX_FILE_MB} MB.`);
      const canvas = await decodeImage(file);
      setSource(canvas);
      setFileName(file.name);
      setFormat(originalFormat(file.name));
      setAreas([]);
      setSelectedId(null);
    } catch (err) {
      setError(err instanceof ImageDecodeError ? err.message : 'Something went wrong while opening this photo.');
    } finally {
      setLoading(false);
    }
  }, []);

  const addArea = (rect?: Rect): void => {
    if (!source) return;
    const id = nextId.current++;
    const r = rect ?? defaultArea(source.width, source.height, areas.length);
    setAreas((prev) => [...prev, { id, ...r, effect }]);
    setSelectedId(id);
    setSaved(null);
    focusAfterRender.current = id;
    setAnnouncement(`Area ${areas.length + 1} added.`);
  };

  const changeArea = (id: number, rect: Rect): void => {
    setAreas((prev) => prev.map((a) => (a.id === id ? { ...a, ...rect } : a)));
    setSaved(null);
  };

  const setAreaEffect = (id: number, next: RedactEffect): void => {
    setAreas((prev) => prev.map((a) => (a.id === id ? { ...a, effect: next } : a)));
    setSaved(null);
  };

  const removeArea = (id: number): void => {
    const index = areas.findIndex((a) => a.id === id);
    const rest = areas.filter((a) => a.id !== id);
    setAreas(rest);
    setSaved(null);
    const next = rest[Math.min(index, rest.length - 1)];
    setSelectedId(next?.id ?? null);
    if (next) focusAfterRender.current = next.id;
    else addButtonRef.current?.focus();
    setAnnouncement(`Area ${index + 1} removed. ${rest.length} left.`);
  };

  const applyToAll = (next: RedactEffect): void => {
    setEffect(next);
    setAreas((prev) => prev.map((a) => ({ ...a, effect: next })));
    setSaved(null);
  };

  const download = async (): Promise<void> => {
    if (!source) return;
    setBusy(true);
    setError(null);
    try {
      const out = document.createElement('canvas');
      out.width = source.width;
      out.height = source.height;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');
      ctx.drawImage(source, 0, 0);
      applyRedactions(out, areas, 1, source.width, source.height);
      const blob = await encodeCanvas(out, format, 0.92);
      const name = `${baseName(fileName)}_redacted.${format}`;
      downloadBlob(blob, name);
      setSaved(`${name} · ${formatBytes(blob.size)}`);
    } catch (err) {
      setError((err as Error).message || 'Could not save the image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category="image" categoryLabel="Images" />

      {error && <ErrorBanner message={error} />}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {!source ? (
        loading ? (
          <div role="status" className="flex h-64 flex-col items-center justify-center gap-3 rounded-card border border-border bg-card text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Opening photo…</span>
          </div>
        ) : (
          <DropZone
            onFilesAdded={(files) => files[0] && void loadFile(files[0])}
            acceptedExtensions={ACCEPTED}
            maxFileSizeMB={MAX_FILE_MB}
            multiple={false}
            categoryName="a photo"
          />
        )
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-label="Photo" className="min-w-0 space-y-3 rounded-card border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground" title={fileName}>
                  {fileName}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {source.width} × {source.height} px
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="iconSm"
                aria-label="Open a different photo"
                title="Open a different photo"
                onClick={() => changeInputRef.current?.click()}
              >
                <ImagePlus className="h-4 w-4" />
              </Button>
              <input
                ref={changeInputRef}
                type="file"
                tabIndex={-1}
                aria-hidden
                accept={ACCEPTED.map((e) => `.${e}`).join(',')}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void loadFile(f);
                  e.target.value = '';
                }}
              />
            </div>
            <div className="relative rounded-btn bg-muted/50 p-3 sm:p-5">
              <RedactStage
                source={source}
                areas={areas}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onChange={changeArea}
                onDraw={(r) => addArea(r)}
                onRemove={removeArea}
                areaRefs={areaRefs}
              />
              {loading && (
                <div className="absolute inset-0 flex items-center justify-center rounded-btn bg-background/70">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Drag on the photo to draw an area, or use Add area. Select an area: arrow keys move it, Shift + arrows resize it, Delete removes it.
            </p>
          </section>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Areas</h2>
              <Button ref={addButtonRef} type="button" variant="outline" className="w-full gap-1.5" onClick={() => addArea()}>
                <Plus className="h-4 w-4" />
                Add area
              </Button>
              <label className="block space-y-1.5">
                <span className="text-xs text-muted-foreground">Effect for all areas</span>
                <select className={selectClass} value={effect} onChange={(e) => applyToAll(e.target.value as RedactEffect)}>
                  {EFFECTS.map((e) => (
                    <option key={e} value={e}>
                      {EFFECT_LABELS[e]}
                    </option>
                  ))}
                </select>
              </label>
              {areas.length === 0 ? (
                <p className="text-xs text-muted-foreground">No areas yet.</p>
              ) : (
                <ul aria-label="Redaction areas" className="divide-y divide-border rounded-btn border border-border">
                  {areas.map((area, i) => (
                    <li
                      key={area.id}
                      className={cn('flex items-center gap-2 px-2 py-1.5', area.id === selectedId && 'bg-muted/60')}
                    >
                      <button
                        type="button"
                        className="w-14 shrink-0 rounded text-left text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => areaRefs.current.get(area.id)?.focus()}
                      >
                        Area {i + 1}
                      </button>
                      <select
                        aria-label={`Effect for area ${i + 1}`}
                        className={cn(selectClass, 'h-8')}
                        value={area.effect}
                        onChange={(e) => setAreaEffect(area.id, e.target.value as RedactEffect)}
                      >
                        {EFFECTS.map((e) => (
                          <option key={e} value={e}>
                            {EFFECT_LABELS[e]}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Remove area ${i + 1}`}
                        title="Remove"
                        onClick={() => removeArea(area.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Export</h2>
              <div role="group" aria-label="Format" className="grid grid-cols-3 gap-1.5">
                {FORMATS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={format === f.value}
                    onClick={() => setFormat(f.value)}
                    className={cn(
                      'inline-flex h-8 items-center justify-center rounded-chip px-2 font-mono text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      format === f.value
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <Button type="button" className="w-full gap-1.5" disabled={busy} onClick={() => void download()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download redacted image
              </Button>
              {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                The saved image has no metadata: camera, date and GPS location are removed.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
