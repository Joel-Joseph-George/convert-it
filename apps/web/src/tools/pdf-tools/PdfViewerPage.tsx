import * as React from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, ChevronUp, FilePlus2, Loader2, Minus, PanelLeft, Plus, Search } from 'lucide-react';
import type * as PdfJs from 'pdfjs-dist';
import type { ToolDefinition } from '@/features/registry/types';
import type { FractionRect } from '@/features/engines/pdfGeometry';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { getToolById } from '@/features/registry/tools';
import { useQueueStore } from '@/features/queue/queueStore';
import { shortcutLabel, useShortcutHints } from '@/features/command/shortcuts';
import {
  findMatches,
  indexPageText,
  matchBoxes,
  matchSnippet,
  type Match,
  type PageText,
  type SearchItem,
} from '@/features/engines/pdf/search';
import { cappedScale } from '@/features/engines/pdf/renderPages';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { setPdfEditorHandoff, setPdfToolHandoff, setSignPdfHandoff } from '@/tools/pdf-pages/handoff';
import { cn } from '@/lib/utils';
import { lowMemoryDevice, MAX_PDF_MB, renderAtScale, useOpenedPdf, type OpenedPdf } from './pdfDoc';
import { PageNav } from './PageNav';

/** CSS pixels per PDF point at 100%. */
const CSS_PER_PT = 96 / 72;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const THUMB_WIDTH = 104;
/** Pages this far outside the view are drawn ahead, and dropped beyond it, so memory stays bounded. */
const RENDER_MARGIN = '1200px 0px';

interface PageSize {
  width: number;
  height: number;
  /** Viewport transform at scale 1, for mapping search matches to the page. */
  transform: number[];
}

type Zoom = number | 'fit';

/** Tools the open PDF can be passed to, and how each takes it. */
const OPEN_IN: { id: string; label: string; via: 'editor' | 'sign' | 'page' | 'queue' }[] = [
  { id: 'pdf-editor', label: 'Edit pages (merge, reorder, rotate)', via: 'editor' },
  { id: 'annotate-pdf', label: 'Annotate (highlight, draw, comment)', via: 'page' },
  { id: 'sign-pdf', label: 'Sign', via: 'sign' },
  { id: 'compress-pdf', label: 'Compress', via: 'queue' },
  { id: 'pdf-to-images', label: 'Save pages as images', via: 'queue' },
  { id: 'pdf-to-word', label: 'Convert to Word', via: 'queue' },
  { id: 'pdf-to-powerpoint', label: 'Convert to PowerPoint', via: 'queue' },
  { id: 'ocr-pdf', label: 'Make searchable (OCR)', via: 'queue' },
  { id: 'protect-pdf', label: 'Add a password', via: 'queue' },
];

/** A page drawn when it comes near the view, and let go when it is far away. */
function ViewerPage({
  pdf,
  index,
  size,
  scale,
  root,
  boxes,
  active,
}: {
  pdf: PdfJs.PDFDocumentProxy;
  index: number;
  size: PageSize;
  /** On-screen scale: CSS pixels per point. */
  scale: number;
  root: HTMLElement | null;
  boxes: FractionRect[];
  active: FractionRect[];
}): React.ReactElement {
  const holder = React.useRef<HTMLDivElement | null>(null);
  const [near, setNear] = React.useState(false);
  const [drawn, setDrawn] = React.useState(false);

  React.useEffect(() => {
    const el = holder.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(([entry]) => setNear(Boolean(entry?.isIntersecting)), {
      root,
      rootMargin: RENDER_MARGIN,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  React.useEffect(() => {
    const el = holder.current;
    if (!el) return;
    if (!near) {
      for (const c of el.querySelectorAll('canvas')) {
        c.width = 0;
        c.height = 0;
      }
      el.querySelector('canvas')?.remove();
      setDrawn(false);
      return;
    }
    let cancelled = false;
    const ratio = Math.min(window.devicePixelRatio || 1, lowMemoryDevice() ? 1.5 : 2);
    const pixelScale = cappedScale(size.width, size.height, scale * ratio, lowMemoryDevice() ? 8_000_000 : 16_000_000);
    void renderAtScale(pdf, index + 1, pixelScale).then(
      (canvas) => {
        if (cancelled) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }
        canvas.className = 'absolute inset-0 h-full w-full';
        canvas.setAttribute('aria-hidden', 'true');
        const old = el.querySelector('canvas');
        if (old) {
          old.width = 0;
          old.height = 0;
          old.replaceWith(canvas);
        } else el.prepend(canvas);
        setDrawn(true);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [near, pdf, index, scale, size.width, size.height]);

  return (
    <div
      ref={holder}
      data-page={index + 1}
      role="img"
      aria-label={`Page ${index + 1}`}
      className="relative mx-auto bg-white shadow-sm ring-1 ring-black/5"
      style={{ width: size.width * scale, height: size.height * scale }}
    >
      {!drawn && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="h-4 w-4 animate-spin text-neutral-400" aria-hidden="true" />
        </div>
      )}
      {boxes.map((b, i) => (
        <span
          key={`m${i}`}
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[1px] bg-yellow-300/50 mix-blend-multiply"
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
        />
      ))}
      {active.map((b, i) => (
        <span
          key={`a${i}`}
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[1px] bg-orange-400/60 mix-blend-multiply ring-2 ring-orange-500"
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
        />
      ))}
    </div>
  );
}

/** A small picture of a page in the page list, drawn when it scrolls into the list. */
function Thumb({
  pdf,
  index,
  size,
  current,
  onPick,
}: {
  pdf: PdfJs.PDFDocumentProxy;
  index: number;
  size: PageSize;
  current: boolean;
  onPick: (page: number) => void;
}): React.ReactElement {
  const ref = React.useRef<HTMLButtonElement | null>(null);
  const [url, setUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      void renderAtScale(pdf, index + 1, (THUMB_WIDTH * ratio) / size.width).then(
        (canvas) => {
          if (cancelled) return;
          setUrl(canvas.toDataURL('image/jpeg', 0.75));
          canvas.width = 0;
          canvas.height = 0;
        },
        () => undefined,
      );
    }, { rootMargin: '300px' });
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [pdf, index, size.width]);

  return (
    <button
      ref={ref}
      type="button"
      aria-label={`Go to page ${index + 1}`}
      aria-current={current ? 'page' : undefined}
      onClick={() => onPick(index + 1)}
      className={cn(
        'flex w-full shrink-0 flex-col items-center gap-1 rounded-btn p-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        current && 'bg-muted text-foreground',
      )}
      style={{ maxWidth: THUMB_WIDTH + 12 }}
    >
      <span
        className={cn('block bg-white ring-1 ring-black/10', current && 'ring-2 ring-primary')}
        style={{ width: THUMB_WIDTH, height: (THUMB_WIDTH * size.height) / size.width }}
      >
        {url && <img src={url} alt="" className="h-full w-full" />}
      </span>
      {index + 1}
    </button>
  );
}

/** PDF Viewer: read a PDF with page thumbnails, zoom and search, then pass it to another tool. */
export default function PdfViewerPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const { doc, loading, error, setError, open, close } = useOpenedPdf();
  const navigate = useNavigate();
  const showHints = useShortcutHints();
  const [sizes, setSizes] = React.useState<PageSize[] | null>(null);
  const [zoom, setZoom] = React.useState<Zoom>('fit');
  const [current, setCurrent] = React.useState(1);
  const [showThumbs, setShowThumbs] = React.useState(false);
  const [viewWidth, setViewWidth] = React.useState(800);
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
  const [query, setQuery] = React.useState('');
  const [matches, setMatches] = React.useState<Match[] | null>(null);
  const [activeMatch, setActiveMatch] = React.useState(0);
  const [searching, setSearching] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const texts = React.useRef<PageText[] | null>(null);
  const searchBox = React.useRef<HTMLInputElement | null>(null);
  const searchRun = React.useRef(0);
  const menu = React.useRef<HTMLDetailsElement | null>(null);

  // The "Open in…" menu closes on a click elsewhere or Escape, like other menus.
  React.useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const el = menu.current;
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) el.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const el = menu.current;
      if (e.key === 'Escape' && el?.open) {
        el.open = false;
        el.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Page sizes, so every page holds its place before it is drawn.
  React.useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    void (async () => {
      const out: PageSize[] = [];
      for (let p = 1; p <= doc.pdf.numPages; p++) {
        const page = await doc.pdf.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        out.push({ width: vp.width, height: vp.height, transform: vp.transform });
        if (cancelled) return;
      }
      setSizes(out);
    })().catch(() => !cancelled && setError('Could not read the pages of this PDF.'));
    return () => {
      cancelled = true;
    };
  }, [doc, setError]);

  React.useEffect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(([entry]) => entry && setViewWidth(entry.contentRect.width));
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  const widest = sizes ? Math.max(...sizes.map((s) => s.width)) : 612;
  const fitScale = Math.max(0.1, (viewWidth - 24) / widest);
  const scale = zoom === 'fit' ? fitScale : zoom * CSS_PER_PT;
  const percent = Math.round((scale / CSS_PER_PT) * 100);

  const load = async (file: File): Promise<void> => {
    setSizes(null);
    texts.current = null;
    setMatches(null);
    setQuery('');
    setCurrent(1);
    setZoom('fit');
    await open(file);
  };

  const goTo = React.useCallback(
    (page: number, yFraction = 0) => {
      const el = scroller?.querySelector<HTMLElement>(`[data-page="${page}"]`);
      if (!scroller || !el) return;
      const top = el.offsetTop + el.offsetHeight * yFraction - (yFraction > 0 ? scroller.clientHeight / 3 : 8);
      scroller.scrollTo({ top: Math.max(0, top) });
      setCurrent(page);
    },
    [scroller],
  );

  // Track the page in view from the scroll position.
  React.useEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const mark = scroller.scrollTop + scroller.clientHeight / 3;
        let page = 1;
        for (const el of scroller.querySelectorAll<HTMLElement>('[data-page]')) {
          if (el.offsetTop <= mark) page = Number(el.dataset.page);
          else break;
        }
        setCurrent(page);
      });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [scroller]);

  // Keep the same page in view when the zoom changes.
  const keepPage = React.useRef(current);
  keepPage.current = current;
  React.useLayoutEffect(() => {
    if (keepPage.current > 1) goTo(keepPage.current);
  }, [scale, goTo]);

  // ⌘F / Ctrl+F jumps to the search box while a PDF is open.
  React.useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchBox.current?.focus();
        searchBox.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc]);

  const showMatch = React.useCallback(
    (list: Match[], i: number) => {
      const m = list[i];
      const page = m && texts.current?.[m.page];
      const size = m && sizes?.[m.page];
      if (!m || !page || !size) return;
      const box = matchBoxes(page, m, size.transform, size)[0];
      goTo(m.page + 1, box?.y ?? 0);
      setAnnouncement(`Match ${i + 1} of ${list.length}, on page ${m.page + 1}.`);
    },
    [goTo, sizes],
  );

  const search = async (text: string): Promise<void> => {
    if (!doc) return;
    const run = ++searchRun.current;
    if (!text.trim()) {
      setMatches(null);
      setAnnouncement('');
      return;
    }
    if (!texts.current) {
      const out: PageText[] = [];
      for (let p = 1; p <= doc.pdf.numPages; p++) {
        if (p % 20 === 1 && doc.pdf.numPages > 40) setSearching(`Reading page ${p} of ${doc.pdf.numPages}…`);
        const page = await doc.pdf.getPage(p);
        const content = await page.getTextContent();
        const items: SearchItem[] = [];
        for (const item of content.items) {
          if ('str' in item) items.push({ str: item.str, transform: item.transform, width: item.width, hasEOL: item.hasEOL });
        }
        out.push(indexPageText(items));
        if (run !== searchRun.current) return;
      }
      texts.current = out;
      setSearching(null);
    }
    if (run !== searchRun.current) return;
    const found = findMatches(texts.current, text);
    setMatches(found);
    setActiveMatch(0);
    if (found.length === 0) {
      const scanned = texts.current.every((t) => t.text.length === 0);
      setAnnouncement(scanned ? 'No text found: this PDF may be a scan. Make it searchable with OCR PDF.' : 'No matches.');
    } else showMatch(found, 0);
  };

  // Search as you type, after a short pause.
  React.useEffect(() => {
    if (!doc) return;
    const t = setTimeout(() => void search(query), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the text or file changes
  }, [query, doc]);

  const step = (by: 1 | -1): void => {
    if (!matches || matches.length === 0) return;
    const next = (activeMatch + by + matches.length) % matches.length;
    setActiveMatch(next);
    showMatch(matches, next);
  };

  const openIn = (target: (typeof OPEN_IN)[number], opened: OpenedPdf): void => {
    const file = opened.file;
    if (target.via === 'editor') setPdfEditorHandoff([file]);
    else if (target.via === 'sign') setSignPdfHandoff(file);
    else if (target.via === 'page') setPdfToolHandoff(target.id, file);
    else {
      const def = getToolById(target.id);
      useQueueStore.getState().addFiles(target.id, [file], def?.outputs[0]?.value ?? 'pdf');
    }
    void navigate({ to: '/tools/$toolId', params: { toolId: target.id } });
  };

  const boxesFor = (pageIndex: number): { all: FractionRect[]; active: FractionRect[] } => {
    const page = texts.current?.[pageIndex];
    const size = sizes?.[pageIndex];
    if (!matches || !page || !size) return { all: [], active: [] };
    const all: FractionRect[] = [];
    const active: FractionRect[] = [];
    matches.forEach((m, i) => {
      if (m.page !== pageIndex) return;
      (i === activeMatch ? active : all).push(...matchBoxes(page, m, size.transform, size));
    });
    return { all, active };
  };

  const activeSnippet = (() => {
    const m = matches?.[activeMatch];
    const page = m && texts.current?.[m.page];
    return m && page ? matchSnippet(page, m) : '';
  })();

  const zoomBy = (dir: 1 | -1): void => {
    const now = scale / CSS_PER_PT;
    const next = dir > 0 ? ZOOMS.find((z) => z > now + 0.01) : [...ZOOMS].reverse().find((z) => z < now - 0.01);
    if (next) setZoom(next);
  };

  const count = doc?.pdf.numPages ?? 0;
  const searchPlaceholder = showHints ? `Search the PDF (${shortcutLabel(['mod', 'F'])})` : 'Search the PDF';

  const thumbs = (horizontal: boolean) =>
    doc &&
    sizes && (
      <nav
        aria-label="Pages"
        className={cn(horizontal ? 'flex gap-1 overflow-x-auto pb-1' : 'max-h-[75vh] space-y-1 overflow-y-auto pr-1')}
      >
        {sizes.map((size, i) => (
          <Thumb key={i} pdf={doc.pdf} index={i} size={size} current={current === i + 1} onPick={(p) => goTo(p)} />
        ))}
      </nav>
    );

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} />
      {error && <ErrorBanner message={error} />}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {!doc ? (
        loading ? (
          <div
            role="status"
            className="flex h-64 items-center justify-center gap-3 rounded-card border border-border bg-card text-sm text-muted-foreground"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Opening PDF…</span>
          </div>
        ) : (
          <DropZone
            onFilesAdded={(files) => files[0] && void load(files[0])}
            acceptedExtensions={['pdf']}
            maxFileSizeMB={MAX_PDF_MB}
            multiple={false}
            categoryName="a PDF"
          />
        )
      ) : (
        <div className="space-y-3">
          <section
            aria-label="Viewer controls"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-border bg-card p-3"
          >
            <p className="min-w-0 max-w-full flex-1 truncate text-sm font-medium text-foreground" title={doc.file.name}>
              {doc.file.name}
            </p>
            <PageNav page={current} count={count} onChange={(p) => goTo(p)} />
            <div role="group" aria-label="Zoom" className="flex items-center gap-1">
              <Button type="button" variant="outline" size="iconSm" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(-1)}>
                <Minus className="h-3.5 w-3.5" />
              </Button>
              <span className="w-11 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
                {percent}%
              </span>
              <Button type="button" variant="outline" size="iconSm" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1)}>
                <Plus className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant={zoom === 'fit' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={zoom === 'fit'}
                onClick={() => setZoom('fit')}
              >
                Fit width
              </Button>
            </div>
            <details ref={menu} className="group relative">
              <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-btn border border-border px-3 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                Open in…
                <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <ul className="absolute right-0 z-20 mt-1 w-64 rounded-card border border-border bg-card p-1 shadow-lg">
                {OPEN_IN.map((target) => (
                  <li key={target.id}>
                    <button
                      type="button"
                      onClick={() => openIn(target, doc)}
                      className="w-full rounded-btn px-2.5 py-2 text-left text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {target.label}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
            <Button
              type="button"
              variant="ghost"
              size="iconSm"
              aria-label="Open a different PDF"
              title="Open a different PDF"
              onClick={close}
            >
              <FilePlus2 className="h-4 w-4" />
            </Button>

            <form
              role="search"
              className="flex w-full flex-wrap items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (matches && matches.length > 0) step(1);
                else void search(query);
              }}
            >
              <label className="relative min-w-0 basis-full sm:basis-auto sm:flex-1">
                <span className="sr-only">Search the PDF</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={searchBox}
                  type="search"
                  value={query}
                  placeholder={searchPlaceholder}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.shiftKey) {
                      e.preventDefault();
                      step(-1);
                    }
                  }}
                  className="h-8 w-full rounded-input border border-input bg-background pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
              <span className="min-w-[4.5rem] text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
                {searching ??
                  (matches === null ? '' : matches.length === 0 ? 'No matches' : `${activeMatch + 1} of ${matches.length}`)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="iconSm"
                aria-label="Previous match"
                title="Previous match"
                disabled={!matches || matches.length === 0}
                onClick={() => step(-1)}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="iconSm"
                aria-label="Next match"
                title="Next match"
                disabled={!matches || matches.length === 0}
                onClick={() => step(1)}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1.5 lg:hidden"
                aria-expanded={showThumbs}
                onClick={() => setShowThumbs((v) => !v)}
              >
                <PanelLeft className="h-3.5 w-3.5" />
                Pages
              </Button>
            </form>
            {activeSnippet && <p className="w-full truncate text-[11px] text-muted-foreground">{activeSnippet}</p>}
          </section>

          {showThumbs && <div className="lg:hidden">{thumbs(true)}</div>}

          <div className="grid items-start gap-3 lg:grid-cols-[132px_minmax(0,1fr)]">
            <div className="hidden lg:block">{thumbs(false)}</div>
            <div
              ref={setScroller}
              tabIndex={0}
              aria-label={`Pages of ${doc.file.name}`}
              className="relative h-[75vh] overflow-auto rounded-card border border-border bg-muted/50 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {sizes ? (
                <div className="space-y-3">
                  {sizes.map((size, i) => {
                    const { all, active } = boxesFor(i);
                    return (
                      <ViewerPage
                        key={i}
                        pdf={doc.pdf}
                        index={i}
                        size={size}
                        scale={scale}
                        root={scroller}
                        boxes={all}
                        active={active}
                      />
                    );
                  })}
                </div>
              ) : (
                <div role="status" className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reading pages…
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
