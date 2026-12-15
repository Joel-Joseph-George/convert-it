import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Crop,
  Download,
  Images,
  Loader2,
  RotateCw,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { EngineError } from '@/features/engines/types';
import {
  buildScanPdf,
  FULL_QUAD,
  isConvexQuad,
  MAX_SCAN_SIDE,
  type Quad,
  type ScanFilter,
  type ScanPaper,
} from '@/features/engines/pdf/scan';
import { downloadBlob, formatBytes } from '@/tools/image-editor/render';
import { createZipArchive } from '@/features/engines/zipUtil';
import { scanImageNames } from '@/features/engines/pdf/scan';
import { ContinueWith } from '@/tools/pdf-pages/ContinueWith';
import { pdfFile } from '@/tools/pdf-pages/openPdfIn';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { useFinePointer } from '@/lib/device';
import { cn } from '@/lib/utils';
import { pdfBlob } from './pdfDoc';
import { captureFrame, loadPhoto, processScan, type Rotation, type WorkingPhoto } from './scanImage';
import { CornerEditor } from './CornerEditor';

const MAX_PAGES = 50;
const MAX_PHOTO_MB = 50;
const THUMB_SIDE = 360;
const PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];

interface ScanItem {
  id: number;
  name: string;
  photo: WorkingPhoto;
  /** Object URL of the working photo, for the corner editor. */
  photoUrl: string;
  quad: Quad;
  rotation: Rotation;
  /** Preview of the straightened page, and the settings it was made with. */
  thumb: { url: string; key: string } | null;
}

const selectClass =
  'h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

function settingsKey(item: ScanItem, filter: ScanFilter): string {
  return `${item.quad.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(';')}|${item.rotation}|${filter}`;
}

/** "scan_2026-12-15": the start of every saved file's name. */
function todayBase(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `scan_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Scan to PDF: take or pick photos of pages, straighten each by its corners, save one PDF. */
export default function ScanToPdfPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const finePointer = useFinePointer();
  const [items, setItems] = React.useState<ScanItem[]>([]);
  const [editing, setEditing] = React.useState<number | null>(null);
  const [draftQuad, setDraftQuad] = React.useState<Quad>(FULL_QUAD);
  const [filter, setFilter] = React.useState<ScanFilter>('color');
  const [paper, setPaper] = React.useState<ScanPaper>('a4');
  const [adding, setAdding] = React.useState(0);
  const [busy, setBusy] = React.useState<null | 'pdf' | 'images'>(null);
  const [progress, setProgress] = React.useState(0);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [output, setOutput] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const [camera, setCamera] = React.useState<MediaStream | null>(null);
  const [cameraBusy, setCameraBusy] = React.useState(false);
  const video = React.useRef<HTMLVideoElement | null>(null);
  const captureInput = React.useRef<HTMLInputElement | null>(null);
  const nextId = React.useRef(1);
  const itemsRef = React.useRef(items);
  itemsRef.current = items;
  const hasCamera = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';

  const mounted = React.useRef(true);

  // Free object URLs and the camera when the page goes.
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.photoUrl);
        if (item.thumb) URL.revokeObjectURL(item.thumb.url);
      }
    };
  }, []);
  React.useEffect(() => {
    if (video.current && camera) {
      video.current.srcObject = camera;
      void video.current.play().catch(() => undefined);
    }
    return () => {
      for (const track of camera?.getTracks() ?? []) track.stop();
    };
  }, [camera]);

  // Make previews of the straightened pages, one at a time, whenever a page or the colour mode changes.
  const stale = items.find((item) => item.thumb?.key !== settingsKey(item, filter));
  React.useEffect(() => {
    if (!stale) return;
    let cancelled = false;
    const key = settingsKey(stale, filter);
    void processScan(stale.photo, stale.quad, stale.rotation, filter, THUMB_SIDE).then(
      ({ blob }) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        setItems((prev) =>
          prev.map((item) => {
            if (item.id !== stale.id) return item;
            if (item.thumb) URL.revokeObjectURL(item.thumb.url);
            return { ...item, thumb: { url, key } };
          }),
        );
      },
      () => {
        if (cancelled) return;
        // Keep going with the others; the page is still saved from the photo.
        setItems((prev) => prev.map((item) => (item.id === stale.id ? { ...item, thumb: { url: '', key } } : item)));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [stale, filter]);

  const addPhoto = (photo: WorkingPhoto, name: string): number => {
    const id = nextId.current++;
    const item: ScanItem = {
      id,
      name,
      photo,
      photoUrl: URL.createObjectURL(photo.blob),
      quad: FULL_QUAD,
      rotation: 0,
      thumb: null,
    };
    setItems((prev) => [...prev, item]);
    setSaved(null);
    return id;
  };

  const startEditing = (item: ScanItem): void => {
    setEditing(item.id);
    setDraftQuad(item.quad);
  };

  const addFiles = async (files: File[]): Promise<void> => {
    setError(null);
    const problems: string[] = [];
    let room = MAX_PAGES - items.length;
    let lastAdded: ScanItem | null = null;
    for (const file of files) {
      if (room <= 0) {
        problems.push(`Up to ${MAX_PAGES} pages fit in one scan.`);
        break;
      }
      if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
        problems.push(`${file.name} is larger than ${MAX_PHOTO_MB} MB.`);
        continue;
      }
      setAdding((n) => n + 1);
      try {
        const photo = await loadPhoto(file);
        room--;
        const id = addPhoto(photo, file.name);
        lastAdded = { id, name: file.name, photo, photoUrl: '', quad: FULL_QUAD, rotation: 0, thumb: null };
      } catch (err) {
        problems.push(err instanceof EngineError ? err.message : `Could not read ${file.name}.`);
      } finally {
        setAdding((n) => n - 1);
      }
    }
    if (problems.length > 0) setError(problems.join(' '));
    // One photo at a time (the usual way on a phone): go straight to its corners.
    if (files.length === 1 && lastAdded) startEditing(lastAdded);
    const added = files.length - problems.length;
    if (added > 0) setAnnouncement(`${added} ${added === 1 ? 'page' : 'pages'} added.`);
  };

  const openCamera = async (): Promise<void> => {
    setError(null);
    setCameraBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      });
      // The page may have been left while the permission prompt was open.
      if (mounted.current) setCamera(stream);
      else for (const track of stream.getTracks()) track.stop();
    } catch {
      setError('The camera could not be opened. Allow camera access in your browser, or add photos instead.');
    } finally {
      setCameraBusy(false);
    }
  };

  const closeCamera = (): void => setCamera(null);

  const capture = async (): Promise<void> => {
    if (!video.current) return;
    if (items.length >= MAX_PAGES) {
      setError(`Up to ${MAX_PAGES} pages fit in one scan.`);
      return;
    }
    try {
      const photo = await captureFrame(video.current);
      addPhoto(photo, `Camera page ${items.length + 1}`);
      setAnnouncement(`Page ${items.length + 1} captured.`);
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not take the picture.');
    }
  };

  const update = (id: number, fn: (item: ScanItem) => ScanItem): void => {
    setItems((prev) => prev.map((item) => (item.id === id ? fn(item) : item)));
    setSaved(null);
  };

  const remove = (id: number): void => {
    setItems((prev) => {
      const gone = prev.find((item) => item.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.photoUrl);
        if (gone.thumb?.url) URL.revokeObjectURL(gone.thumb.url);
      }
      return prev.filter((item) => item.id !== id);
    });
    if (editing === id) setEditing(null);
    setSaved(null);
    setAnnouncement('Page removed.');
  };

  const move = (index: number, by: -1 | 1): void => {
    setItems((prev) => {
      const to = index + by;
      if (to < 0 || to >= prev.length) return prev;
      const next = prev.slice();
      const [it] = next.splice(index, 1);
      if (it) next.splice(to, 0, it);
      return next;
    });
    setAnnouncement(`Page moved to position ${index + by + 1}.`);
  };

  /** Straighten and filter every page, in order, as JPEGs. */
  const renderPages = async (): Promise<{ blob: Blob; width: number; height: number }[]> => {
    const pages = [];
    for (const [i, item] of items.entries()) {
      pages.push(await processScan(item.photo, item.quad, item.rotation, filter, MAX_SCAN_SIDE));
      setProgress(Math.round(((i + 1) / items.length) * 100));
    }
    return pages;
  };

  const save = async (): Promise<void> => {
    setBusy('pdf');
    setError(null);
    setProgress(0);
    try {
      const rendered = await renderPages();
      const pages = [];
      for (const { blob, width, height } of rendered) pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width, height });
      const bytes = await buildScanPdf(pages, paper);
      const name = `${todayBase()}.pdf`;
      const blob = pdfBlob(bytes);
      downloadBlob(blob, name);
      setOutput(pdfFile(blob, name));
      setSaved(`${name} · ${formatBytes(blob.size)} · ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`);
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not make the PDF.');
    } finally {
      setBusy(null);
    }
  };

  /** The same straightened pages as JPG pictures: one file, or a ZIP for several. */
  const saveImages = async (): Promise<void> => {
    setBusy('images');
    setError(null);
    setProgress(0);
    try {
      const rendered = await renderPages();
      const names = scanImageNames(todayBase(), rendered.length);
      const first = rendered[0];
      let name: string;
      let blob: Blob;
      if (rendered.length === 1 && first) {
        name = names[0] ?? `${todayBase()}.jpg`;
        blob = first.blob;
      } else {
        name = `${todayBase()}.zip`;
        blob = await createZipArchive(rendered.map((page, i) => ({ name: names[i] ?? `page_${i + 1}.jpg`, data: page.blob })));
      }
      downloadBlob(blob, name);
      // Continue with is for PDFs: pictures have nowhere to go next here.
      setOutput(null);
      setSaved(`${name} · ${formatBytes(blob.size)} · ${rendered.length} ${rendered.length === 1 ? 'picture' : 'pictures'}`);
    } catch (err) {
      setError(err instanceof EngineError ? err.message : 'Could not save the pictures.');
    } finally {
      setBusy(null);
    }
  };

  const edited = items.find((item) => item.id === editing) ?? null;
  const quadOk = isConvexQuad(draftQuad);

  const takePhoto = (
    <>
      <input
        ref={captureInput}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Take a photo of a page"
        tabIndex={-1}
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) void addFiles(files);
        }}
      />
      <Button type="button" className="gap-1.5" onClick={() => captureInput.current?.click()}>
        <Camera className="h-4 w-4" />
        Take a photo
      </Button>
    </>
  );

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} />
      {error && <ErrorBanner message={error} />}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {edited ? (
        <section aria-label="Adjust the corners" className="space-y-3 rounded-card border border-border bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-foreground">
              Page {items.indexOf(edited) + 1}: line the corners up with the page
            </h2>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setDraftQuad(FULL_QUAD)}>
                Use the whole photo
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!quadOk}
                onClick={() => {
                  update(edited.id, (item) => ({ ...item, quad: draftQuad }));
                  setEditing(null);
                  setAnnouncement('Corners set.');
                }}
              >
                Done
              </Button>
            </div>
          </div>
          <div className="rounded-btn bg-muted/50 p-3 sm:p-5">
            <CornerEditor
              url={edited.photoUrl}
              width={edited.photo.width}
              height={edited.photo.height}
              quad={draftQuad}
              onChange={setDraftQuad}
              describe={
                finePointer
                  ? 'Drag the corner, or use the arrow keys to move it (Shift moves it further).'
                  : 'Drag the corner with your finger.'
              }
            />
          </div>
          <p className={cn('text-[11px]', quadOk ? 'text-muted-foreground' : 'text-destructive')}>
            {quadOk
              ? finePointer
                ? 'Drag each blue dot to a corner of the page, or select a dot and use the arrow keys. The page is straightened when you save.'
                : 'Drag each blue dot to a corner of the page. The page is straightened when you save.'
              : 'The corners cross over. Drag them so they outline the page, top left first, going round clockwise.'}
          </p>
        </section>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-label="Pages" className="min-w-0 space-y-4">
            {camera && (
              <div className="space-y-3 rounded-card border border-border bg-card p-3 sm:p-4">
                <video
                  ref={video}
                  muted
                  playsInline
                  aria-label="Camera preview"
                  className="mx-auto max-h-[60vh] w-full rounded-btn bg-black object-contain"
                />
                <div className="flex flex-wrap justify-center gap-2">
                  <Button type="button" className="gap-1.5" onClick={() => void capture()}>
                    <Camera className="h-4 w-4" />
                    Capture page
                  </Button>
                  <Button type="button" variant="outline" className="gap-1.5" onClick={closeCamera}>
                    <X className="h-4 w-4" />
                    Close camera
                  </Button>
                </div>
              </div>
            )}

            {items.length === 0 && !camera ? (
              <div className="space-y-3">
                {!finePointer && <div className="flex justify-center">{takePhoto}</div>}
                <DropZone
                  onFilesAdded={(files) => void addFiles(files)}
                  acceptedExtensions={PHOTO_EXTENSIONS}
                  maxFileSizeMB={MAX_PHOTO_MB}
                  categoryName="photos of pages"
                />
                {finePointer && hasCamera && (
                  <div className="flex justify-center">
                    <Button type="button" variant="outline" className="gap-1.5" disabled={cameraBusy} onClick={() => void openCamera()}>
                      {cameraBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
                      Use your camera
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {items.length > 0 && (
                  <ol aria-label="Scanned pages" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                    {items.map((item, i) => (
                      <li key={item.id} className="space-y-2 rounded-card border border-border bg-card p-2">
                        <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-btn bg-muted/50">
                          {item.thumb?.url ? (
                            <img src={item.thumb.url} alt={`Page ${i + 1}`} className="max-h-full max-w-full shadow-sm" />
                          ) : item.thumb ? (
                            <span className="px-2 text-center text-[11px] text-muted-foreground">No preview</span>
                          ) : (
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={`Preparing page ${i + 1}`} />
                          )}
                        </div>
                        <p className="truncate text-[11px] text-muted-foreground" title={item.name}>
                          {i + 1}. {item.name}
                        </p>
                        <div className="flex flex-wrap gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="iconSm"
                            aria-label={`Adjust the corners of page ${i + 1}`}
                            title="Adjust corners"
                            onClick={() => startEditing(item)}
                          >
                            <Crop className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="iconSm"
                            aria-label={`Turn page ${i + 1} clockwise`}
                            title="Turn clockwise"
                            onClick={() => update(item.id, (it) => ({ ...it, rotation: ((it.rotation + 90) % 360) as Rotation }))}
                          >
                            <RotateCw className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="iconSm"
                            aria-label={`Move page ${i + 1} earlier`}
                            title="Move earlier"
                            disabled={i === 0}
                            onClick={() => move(i, -1)}
                          >
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="iconSm"
                            aria-label={`Move page ${i + 1} later`}
                            title="Move later"
                            disabled={i === items.length - 1}
                            onClick={() => move(i, 1)}
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="iconSm"
                            aria-label={`Remove page ${i + 1}`}
                            title="Remove"
                            onClick={() => remove(item.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {!finePointer && takePhoto}
                  <DropZone
                    compact
                    className="min-w-0 flex-1"
                    onFilesAdded={(files) => void addFiles(files)}
                    acceptedExtensions={PHOTO_EXTENSIONS}
                    maxFileSizeMB={MAX_PHOTO_MB}
                    categoryName="photos"
                  />
                  {finePointer && hasCamera && !camera && (
                    <Button type="button" variant="outline" className="gap-1.5" disabled={cameraBusy} onClick={() => void openCamera()}>
                      <Video className="h-4 w-4" />
                      Use your camera
                    </Button>
                  )}
                </div>
              </>
            )}
            {adding > 0 && (
              <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Adding photos…
              </p>
            )}
          </section>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Save</h2>
              <label className="block space-y-1.5">
                <span className="text-xs text-muted-foreground">Colour</span>
                <select className={selectClass} value={filter} onChange={(e) => setFilter(e.target.value as ScanFilter)}>
                  <option value="color">Colour</option>
                  <option value="gray">Greyscale</option>
                  <option value="bw">Black and white (crisp text)</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-muted-foreground">Paper size (PDF)</span>
                <select className={selectClass} value={paper} onChange={(e) => setPaper(e.target.value as ScanPaper)}>
                  <option value="a4">A4</option>
                  <option value="letter">US Letter</option>
                  <option value="fit">Same shape as the page</option>
                </select>
              </label>
              <Button type="button" className="w-full gap-1.5" disabled={busy !== null || items.length === 0} onClick={() => void save()}>
                {busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {busy === 'pdf' ? `Making PDF… ${progress}%` : 'Save PDF'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full gap-1.5"
                disabled={busy !== null || items.length === 0}
                onClick={() => void saveImages()}
              >
                {busy === 'images' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Images className="h-4 w-4" />}
                {busy === 'images' ? `Saving pictures… ${progress}%` : items.length > 1 ? 'Save as JPG pictures (ZIP)' : 'Save as JPG picture'}
              </Button>
              {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
              {saved && output && <ContinueWith file={output} from="scan-to-pdf" />}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {finePointer
                  ? 'Photos stay on this device. Lay the page on a dark, flat surface in good light for the cleanest scan.'
                  : 'Photos stay on your phone. Lay the page on a dark, flat surface in good light, and hold the phone straight above it.'}
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
