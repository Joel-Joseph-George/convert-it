import * as React from "react";
import { useFinePointer } from "@/lib/device";
import type * as PdfJs from "pdfjs-dist";
import {
  ArrowDownUp,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  Loader2,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/tool/DropZone";
import { createZipArchive } from "@/features/engines/zipUtil";
import { downloadBlob } from "@/tools/image-editor/render";
import { cn } from "@/lib/utils";
import {
  baseName,
  buildPdf,
  duplicatePages,
  type EditorPage,
  keepParity,
  reversePages,
  type EditorSource,
  type ImageFit,
  movePage,
  openPreview,
  PdfPageError,
  renderPreview,
  splitPages,
} from "./pdfPages";
import { takePdfEditorHandoff } from "./handoff";
import { ContinueWith } from "./ContinueWith";
import { pdfFile } from "./openPdfIn";
import { EngineError } from "@/features/engines/types";
import { checkInputSize } from "@/features/engines/image/limits";
import {
  HEIC_EXTENSIONS,
  TIFF_EXTENSIONS,
  toDrawableImages,
} from "@/features/engines/pdf/imageInputs";
import { ErrorBanner, ToolPageHeader } from "./ToolPageHeader";

const MAX_FILE_MB = 100;
const MAX_FILES = 50;
const THUMB_WIDTH = 160;
const PDF_EXTENSIONS = ["pdf"];
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];
/** Pictures the browser can't draw: decoded to JPEG or PNG when added (a TIFF can hold several pages). */
const DECODED_EXTENSIONS = [...HEIC_EXTENSIONS, ...TIFF_EXTENSIONS];
const ACCEPTED = [...PDF_EXTENSIONS, ...IMAGE_EXTENSIONS, ...DECODED_EXTENSIONS];
/** Colours that tell files apart on the page grid (same in light and dark themes). */
const SOURCE_COLORS = [
  "bg-sky-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-violet-500",
  "bg-lime-500",
  "bg-orange-500",
  "bg-teal-500",
];

interface Source extends EditorSource {
  pageCount: number;
  /** Short label shown on each page when there are several files: A, B, C… */
  label: string;
  color: string;
}

interface PageItem extends EditorPage {
  /** Stable key for React, drag-and-drop and selection. */
  key: string;
}

interface Thumb {
  url: string;
  width: number;
  height: number;
}

const thumbKey = (sourceId: string, index: number): string =>
  `${sourceId}:${index}`;

function sourceLabel(n: number): string {
  let label = "";
  for (let i = n; i >= 0; i = Math.floor(i / 26) - 1) {
    label = String.fromCharCode(65 + (i % 26)) + label;
  }
  return label;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

function pagesOf(source: Source): PageItem[] {
  return Array.from({ length: source.pageCount }, (_, index) => ({
    key: `${source.id}-${index}`,
    sourceId: source.id,
    index,
    rotation: 0,
  }));
}

function rotated(page: PageItem, by: number): PageItem {
  return { ...page, rotation: (((page.rotation + by) % 360) + 360) % 360 };
}

async function imageThumb(file: File): Promise<Thumb> {
  const bitmap = await createImageBitmap(file);
  const scale = THUMB_WIDTH / bitmap.width;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return {
    url: canvas.toDataURL("image/jpeg", 0.8),
    width: canvas.width,
    height: canvas.height,
  };
}

export default function PdfEditorPage(): React.ReactElement {
  const finePointer = useFinePointer();
  const [sources, setSources] = React.useState<Source[]>([]);
  const [pages, setPages] = React.useState<PageItem[]>([]);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [lastClicked, setLastClicked] = React.useState<string | null>(null);
  const [thumbs, setThumbs] = React.useState<Record<string, Thumb>>({});
  const [imageFit, setImageFit] = React.useState<ImageFit>("a4");
  const [loading, setLoading] = React.useState(0);
  const [saving, setSaving] = React.useState<null | "all" | "selected" | "split">(null);
  // The PDF last saved, for "Continue with"; any edit makes it out of date.
  const [output, setOutput] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);
  /** pdf.js documents still rendering thumbnails, by source id. */
  const tasks = React.useRef(new Map<string, PdfJs.PDFDocumentLoadingTask>());
  const nextId = React.useRef(0);
  const sourceCount = React.useRef(0);
  const copyCount = React.useRef(0);
  const [announcement, setAnnouncement] = React.useState("");

  React.useEffect(() => {
    const open = tasks.current;
    return () => {
      for (const task of open.values()) void task.destroy();
    };
  }, []);

  // Files shared to ConvertIt from another app.
  React.useEffect(() => {
    const shared = takePdfEditorHandoff();
    if (shared.length > 0) void addFiles(shared);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  const renderThumbs = async (
    source: Source,
    task: PdfJs.PDFDocumentLoadingTask,
    pdf: PdfJs.PDFDocumentProxy,
  ): Promise<void> => {
    try {
      // One by one, so large PDFs show something quickly.
      for (let p = 1; p <= pdf.numPages; p++) {
        if (tasks.current.get(source.id) !== task) return;
        const canvas = await renderPreview(pdf, p, THUMB_WIDTH);
        const thumb = {
          url: canvas.toDataURL("image/jpeg", 0.8),
          width: canvas.width,
          height: canvas.height,
        };
        setThumbs((prev) => ({ ...prev, [thumbKey(source.id, p - 1)]: thumb }));
      }
    } catch {
      // Thumbnails are a convenience; saving reads the file again with pdf-lib.
    } finally {
      if (tasks.current.get(source.id) === task) {
        tasks.current.delete(source.id);
        void task.destroy();
      }
    }
  };

  const addFiles = async (files: File[]): Promise<void> => {
    setError(null);
    const problems: string[] = [];
    let room = MAX_FILES - sources.length;

    const addImage = async (file: File): Promise<void> => {
      // A small file can claim to be a huge picture; refuse those before decoding.
      await checkInputSize(file);
      const n = sourceCount.current++;
      const thumb = await imageThumb(file).catch(() => {
        throw new PdfPageError(`Could not read the image ${file.name}.`);
      });
      const source: Source = {
        id: `s${nextId.current++}`,
        file,
        label: sourceLabel(n),
        color: SOURCE_COLORS[n % SOURCE_COLORS.length] ?? "bg-sky-500",
        kind: "image",
        pageCount: 1,
      };
      setThumbs((prev) => ({ ...prev, [thumbKey(source.id, 0)]: thumb }));
      setSources((prev) => [...prev, source]);
      setPages((prev) => [...prev, ...pagesOf(source)]);
    };

    for (const file of files) {
      const ext = extensionOf(file.name);
      if (!ACCEPTED.includes(ext)) {
        problems.push(`${file.name} is not a PDF or a JPG, PNG, WebP, HEIC or TIFF image.`);
        continue;
      }
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        problems.push(`${file.name} is larger than ${MAX_FILE_MB} MB.`);
        continue;
      }
      if (room <= 0) {
        problems.push(`You can add up to ${MAX_FILES} files.`);
        break;
      }
      setLoading((v) => v + 1);
      try {
        if (DECODED_EXTENSIONS.includes(ext)) {
          const decoded = await toDrawableImages(file);
          if (decoded.length > room) {
            problems.push(`${file.name} has ${decoded.length} pages; only the first ${room} fit (up to ${MAX_FILES} files).`);
          }
          for (const image of decoded.slice(0, room)) {
            room--;
            await addImage(image);
          }
        } else if (IMAGE_EXTENSIONS.includes(ext)) {
          room--;
          await addImage(file);
        } else {
          room--;
          const n = sourceCount.current++;
          const task = await openPreview(await file.arrayBuffer());
          const pdf = await task.promise.catch((err: unknown) => {
            void task.destroy();
            throw new PdfPageError(
              err instanceof Error && err.name === "PasswordException"
                ? `${file.name} is password protected. Unlock it first with Unlock PDF.`
                : `Could not read ${file.name}.`,
            );
          });
          const source: Source = {
            id: `s${nextId.current++}`,
            file,
            label: sourceLabel(n),
            color: SOURCE_COLORS[n % SOURCE_COLORS.length] ?? "bg-sky-500",
            kind: "pdf",
            pageCount: pdf.numPages,
          };
          tasks.current.set(source.id, task);
          setSources((prev) => [...prev, source]);
          setPages((prev) => [...prev, ...pagesOf(source)]);
          void renderThumbs(source, task, pdf);
        }
      } catch (err) {
        problems.push(
          err instanceof PdfPageError || err instanceof EngineError
            ? err.message
            : `Could not read ${file.name}.`,
        );
      } finally {
        setLoading((v) => v - 1);
      }
    }
    if (problems.length > 0) setError(problems.join(" "));
  };

  const removeSource = (id: string): void => {
    const task = tasks.current.get(id);
    if (task) {
      tasks.current.delete(id);
      void task.destroy();
    }
    setSources((prev) => prev.filter((s) => s.id !== id));
    setPages((prev) => prev.filter((p) => p.sourceId !== id));
    setSelected((prev) => {
      const next = new Set([...prev].filter((key) => !key.startsWith(`${id}-`)));
      return next.size === prev.size ? prev : next;
    });
  };

  const startOver = (): void => {
    for (const task of tasks.current.values()) void task.destroy();
    tasks.current.clear();
    sourceCount.current = 0;
    setSources([]);
    setPages([]);
    setSelected(new Set());
    setThumbs({});
    setError(null);
  };

  const reset = (): void => {
    setPages(sources.flatMap(pagesOf));
    setSelected(new Set());
  };

  const toggleSelect = (key: string, shift: boolean): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      const from = lastClicked ? pages.findIndex((p) => p.key === lastClicked) : -1;
      const to = pages.findIndex((p) => p.key === key);
      if (shift && from !== -1 && to !== -1) {
        // Shift-click selects the whole range, like a file manager.
        const [a, b] = from < to ? [from, to] : [to, from];
        for (const page of pages.slice(a, b + 1)) next.add(page.key);
      } else if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
    setLastClicked(key);
  };

  const hasSelection = selected.size > 0;
  /** Bulk actions apply to the selection, or to every page when nothing is selected. */
  const rotateTargets = (by: number): void =>
    setPages((prev) =>
      prev.map((p) => (!hasSelection || selected.has(p.key) ? rotated(p, by) : p)),
    );

  const deleteSelected = (): void => {
    setPages((prev) => prev.filter((p) => !selected.has(p.key)));
    setSelected(new Set());
  };

  const duplicateSelected = (): void => {
    // The copy's key keeps the source id prefix, so removing the file removes its copies too.
    setPages((prev) => duplicatePages(prev, selected, (p) => `${p.key}~${copyCount.current++}`));
    setAnnouncement(`${selected.size} ${selected.size === 1 ? "page" : "pages"} duplicated.`);
  };

  const reverseTargets = (): void => {
    setPages((prev) => reversePages(prev, selected));
    setAnnouncement(hasSelection ? "Selected pages reversed." : "Page order reversed.");
  };

  const keepOnly = (parity: "odd" | "even"): void => {
    const kept = keepParity(pages, parity);
    const keys = new Set(kept.map((p) => p.key));
    setPages(kept);
    setSelected((prev) => new Set([...prev].filter((key) => keys.has(key))));
    setAnnouncement(`Kept the ${kept.length} ${parity} ${kept.length === 1 ? "page" : "pages"}.`);
  };

  React.useEffect(() => setOutput(null), [pages, sources, imageFit]);

  const outputBase = (): string => {
    const first = sources[0];
    const name = first ? baseName(first.file.name) : "document";
    return sources.length > 1 ? `${name}_combined` : `${name}_edited`;
  };

  const save = async (mode: "all" | "selected" | "split"): Promise<void> => {
    setSaving(mode);
    setError(null);
    try {
      const chosen = mode === "selected" ? pages.filter((p) => selected.has(p.key)) : pages;
      if (mode === "split") {
        const files = await splitPages(sources, chosen, imageFit);
        const zip = await createZipArchive(
          files.map((data, i) => ({ name: `${outputBase()}_page-${i + 1}.pdf`, data })),
        );
        downloadBlob(zip, `${outputBase()}_pages.zip`);
      } else {
        const out = await buildPdf(sources, chosen, imageFit);
        const name = `${outputBase()}${mode === "selected" ? "_selected" : ""}.pdf`;
        downloadBlob(new Blob([out.slice().buffer], { type: "application/pdf" }), name);
        setOutput(pdfFile(out.slice(), name));
      }
    } catch (err) {
      setError(err instanceof PdfPageError ? err.message : "Could not save the PDF.");
    } finally {
      setSaving(null);
    }
  };

  const original = sources.flatMap(pagesOf);
  const changed =
    pages.length !== original.length ||
    pages.some((p, i) => p.key !== original[i]?.key || p.rotation !== 0);
  const hasImages = sources.some((s) => s.kind === "image");
  const multiSource = sources.length > 1;
  const busy = saving !== null;

  return (
    <div className="space-y-6">
      <ToolPageHeader
        toolId="pdf-editor"
        title="PDF Editor"
        description="Add PDFs and images, then reorder, rotate, delete or split pages. Save one PDF, only the pages you pick, or one PDF per page."
      />

      {error && <ErrorBanner message={error} />}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {sources.length === 0 ? (
        loading > 0 ? (
          <div className="flex h-64 items-center justify-center gap-3 rounded-card border border-border bg-card text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Opening files…</span>
          </div>
        ) : (
          <DropZone
            onFilesAdded={(files) => void addFiles(files)}
            acceptedExtensions={ACCEPTED}
            maxFileSizeMB={MAX_FILE_MB}
            multiple
            categoryName="PDFs or images"
          />
        )
      ) : (
        <div className="space-y-4">
          <DropZone
            onFilesAdded={(files) => void addFiles(files)}
            acceptedExtensions={ACCEPTED}
            maxFileSizeMB={MAX_FILE_MB}
            multiple
            compact
            categoryName="PDFs or images"
          />

          {/* Files */}
          <ul aria-label="Files" className="flex flex-wrap gap-2">
            {sources.map((source) => (
              <li
                key={source.id}
                className="flex max-w-full items-center gap-2 rounded-btn border border-border bg-card py-1 pl-2 pr-1 text-xs"
              >
                <span
                  className={cn(
                    "flex h-5 min-w-5 items-center justify-center rounded-[4px] px-1 font-mono text-[10px] font-semibold text-white",
                    source.color,
                  )}
                >
                  {source.label}
                </span>
                <span className="truncate text-foreground" title={source.file.name}>
                  {source.file.name}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {source.kind === "image"
                    ? "image"
                    : `${source.pageCount} ${source.pageCount === 1 ? "page" : "pages"}`}
                </span>
                <IconButton label={`Remove ${source.file.name}`} onClick={() => removeSource(source.id)}>
                  <X className="h-3.5 w-3.5" />
                </IconButton>
              </li>
            ))}
            {loading > 0 && (
              <li className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Opening…
              </li>
            )}
          </ul>

          <section
            aria-label="Pages"
            className="space-y-4 rounded-card border border-border bg-card p-3 sm:p-4"
          >
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-mono text-[11px] text-muted-foreground">
                  {pages.length} {pages.length === 1 ? "page" : "pages"}
                  {hasSelection && ` · ${selected.size} selected`}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setSelected(
                      hasSelection ? new Set() : new Set(pages.map((p) => p.key)),
                    )
                  }
                  disabled={pages.length === 0}
                >
                  {hasSelection ? (
                    <Square className="mr-1.5 h-3.5 w-3.5" />
                  ) : (
                    <CheckSquare className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  {hasSelection ? "Clear selection" : "Select all"}
                </Button>
                <div
                  role="group"
                  aria-label={hasSelection ? "Rotate selected pages" : "Rotate all pages"}
                  className="flex items-center gap-0.5 rounded-btn border border-border bg-card pl-2.5 pr-0.5"
                >
                  <span className="mr-1 text-xs text-muted-foreground">
                    {hasSelection ? "Rotate selected" : "Rotate all"}
                  </span>
                  <IconButton
                    label={hasSelection ? "Rotate selected pages left" : "Rotate all pages left"}
                    onClick={() => rotateTargets(-90)}
                    disabled={pages.length === 0}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton
                    label={hasSelection ? "Rotate selected pages right" : "Rotate all pages right"}
                    onClick={() => rotateTargets(90)}
                    disabled={pages.length === 0}
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={reverseTargets}
                  disabled={pages.length < 2 || selected.size === 1}
                >
                  <ArrowDownUp className="mr-1.5 h-3.5 w-3.5" />
                  {hasSelection ? "Reverse selected" : "Reverse order"}
                </Button>
                <div
                  role="group"
                  aria-label="Keep pages"
                  className="flex items-center gap-0.5 rounded-btn border border-border bg-card pl-2.5 pr-0.5"
                >
                  <span className="mr-1 text-xs text-muted-foreground">Keep</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    aria-label="Keep odd pages"
                    onClick={() => keepOnly("odd")}
                    disabled={pages.length < 2}
                  >
                    Odd
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    aria-label="Keep even pages"
                    onClick={() => keepOnly("even")}
                    disabled={pages.length < 2}
                  >
                    Even
                  </Button>
                </div>
                {hasSelection && (
                  <Button variant="secondary" size="sm" onClick={duplicateSelected}>
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Duplicate selected
                  </Button>
                )}
                {hasSelection && (
                  <Button variant="secondary" size="sm" onClick={deleteSelected}>
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Delete selected
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" disabled={!changed} onClick={reset}>
                  <Undo2 className="mr-1.5 h-3.5 w-3.5" />
                  Reset
                </Button>
                <Button variant="secondary" size="sm" onClick={startOver}>
                  Start over
                </Button>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              {finePointer
                ? "Drag a page to move it, or use the arrow buttons. Click a page's checkbox to select it; shift-click selects a range. Reverse, Keep odd or even, and Duplicate work on the current order. Changes only apply when you save."
                : "Use the arrow buttons to move a page. Tap a page's checkbox to select it. Reverse, Keep odd or even, and Duplicate work on the current order. Changes only apply when you save."}
            </p>

            {pages.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Every page was deleted. Press Reset to bring them back.
              </p>
            ) : (
              <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
                {pages.map((page, index) => {
                  const source = sources.find((s) => s.id === page.sourceId);
                  const thumb = thumbs[thumbKey(page.sourceId, page.index)];
                  const isSelected = selected.has(page.key);
                  // "3" for one PDF; "A3", "B1" and "C" (an image) once there are several files.
                  const prefix = multiSource && source ? source.label : "";
                  const name =
                    source?.kind === "image"
                      ? prefix || "image"
                      : `${prefix}${page.index + 1}`;
                  const sideways = page.rotation % 180 !== 0;
                  // Shrink sideways thumbnails so they still fit their square.
                  const scale =
                    thumb && sideways
                      ? Math.min(thumb.width, thumb.height) /
                        Math.max(thumb.width, thumb.height)
                      : 1;
                  return (
                    <li
                      key={page.key}
                      draggable
                      onDragStart={(e) => {
                        setDragFrom(index);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(index));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(index);
                      }}
                      onDragLeave={() => setDragOver((v) => (v === index ? null : v))}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragFrom !== null) {
                          setPages((prev) => movePage(prev, dragFrom, index));
                        } else if (e.dataTransfer.files.length > 0) {
                          void addFiles(Array.from(e.dataTransfer.files));
                        }
                        setDragFrom(null);
                        setDragOver(null);
                      }}
                      onDragEnd={() => {
                        setDragFrom(null);
                        setDragOver(null);
                      }}
                      aria-label={`Page ${name}, position ${index + 1}`}
                      className={cn(
                        "group relative flex cursor-grab flex-col gap-2 rounded-btn border bg-background p-2 transition-colors active:cursor-grabbing",
                        dragOver === index && dragFrom !== index
                          ? "border-primary ring-2 ring-primary/30"
                          : isSelected
                            ? "border-primary bg-primary/5"
                            : "border-border",
                        dragFrom === index && "opacity-40",
                      )}
                    >
                      <label className="absolute left-3 top-3 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] bg-background/90 shadow-sm">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => undefined}
                          onClick={(e) => toggleSelect(page.key, e.shiftKey)}
                          aria-label={`Select page ${name}`}
                          className="h-3.5 w-3.5 cursor-pointer accent-[var(--primary)]"
                        />
                      </label>
                      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-[6px] bg-muted/50">
                        {thumb ? (
                          <img
                            src={thumb.url}
                            alt=""
                            draggable={false}
                            className="max-h-full max-w-full shadow-sm transition-transform"
                            style={{ transform: `rotate(${page.rotation}deg) scale(${scale})` }}
                          />
                        ) : (
                          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
                          {multiSource && source && (
                            <span
                              aria-hidden
                              className={cn("h-2 w-2 shrink-0 rounded-full", source.color)}
                            />
                          )}
                          <span className="truncate">
                            {name}
                            {page.rotation ? ` · ${page.rotation}°` : ""}
                          </span>
                        </span>
                        <div className="flex items-center">
                          <IconButton
                            label={`Move page ${name} earlier`}
                            disabled={index === 0}
                            onClick={() => setPages((prev) => movePage(prev, index, index - 1))}
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </IconButton>
                          <IconButton
                            label={`Move page ${name} later`}
                            disabled={index === pages.length - 1}
                            onClick={() => setPages((prev) => movePage(prev, index, index + 1))}
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </IconButton>
                          <IconButton
                            label={`Rotate page ${name}`}
                            onClick={() =>
                              setPages((prev) =>
                                prev.map((p) => (p.key === page.key ? rotated(p, 90) : p)),
                              )
                            }
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </IconButton>
                          <IconButton
                            label={`Delete page ${name}`}
                            onClick={() => {
                              setPages((prev) => prev.filter((p) => p.key !== page.key));
                              setSelected((prev) => {
                                if (!prev.has(page.key)) return prev;
                                const next = new Set(prev);
                                next.delete(page.key);
                                return next;
                              });
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* Save */}
          <section
            aria-label="Save"
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card p-3 sm:p-4"
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {hasImages && (
                <label className="flex items-center gap-2">
                  <span>Image pages</span>
                  <select
                    value={imageFit}
                    onChange={(e) => setImageFit(e.target.value as ImageFit)}
                    className="h-8 rounded-input border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="a4">Fit to A4</option>
                    <option value="original">Image size</option>
                  </select>
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void save("split")}
                disabled={busy || pages.length === 0}
              >
                {saving === "split" ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileArchive className="mr-1.5 h-3.5 w-3.5" />
                )}
                One PDF per page (ZIP)
              </Button>
              {hasSelection && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void save("selected")}
                  disabled={busy}
                >
                  {saving === "selected" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Save selected ({selected.size})
                </Button>
              )}
              <Button size="sm" onClick={() => void save("all")} disabled={busy || pages.length === 0}>
                {saving === "all" ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save PDF
              </Button>
            </div>
          </section>
          {output && (
            <section aria-label="Next" className="rounded-card border border-border bg-card p-3 sm:p-4">
              <ContinueWith file={output} from="pdf-editor" row />
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}
