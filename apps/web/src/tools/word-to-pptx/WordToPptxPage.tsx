import * as React from 'react';
import { ArrowDown, ArrowUp, Download, FilePlus2, GripVertical, Loader2, Plus, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { Button } from '@/components/ui/button';
import { DropZone } from '@/components/tool/DropZone';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { downloadBlob, formatBytes } from '@/tools/image-editor/render';
import { agendaItems, newSlide, THEMES, themeById, toDeck, type Deck, type EditSlide, type ThemeId } from 'doc-to-slides';
import { SlidePreview, type PreviewView } from './SlidePreview';
import { useHistory } from './useHistory';

const ACCEPTED = ['docx'];
const MAX_FILE_MB = 25;
const BULLET_CHOICES = [3, 4, 5, 6];
/** `selected` values for the two slides that aren't in deck.slides. */
const COVER = -2;
const AGENDA = -1;

const fieldClass =
  'w-full rounded-btn border border-border bg-card px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';
const labelClass = 'text-[11px] font-medium uppercase tracking-wider text-muted-foreground';

function baseName(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name || 'presentation';
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = list.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function isTextField(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

/** A text box that grows with its text, so long bullets stay readable. */
function AutoText(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.ReactElement {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} className={cn(fieldClass, 'resize-none leading-snug', props.className)} />;
}

/** Word to PowerPoint: key points picked from each section, edited here, saved as .pptx. */
export default function WordToPptxPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const history = useHistory<Deck>();
  const deck = history.value;
  const [selected, setSelected] = React.useState(0);
  const [theme, setTheme] = React.useState<ThemeId>('light');
  const [perSlide, setPerSlide] = React.useState(4);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);
  const nextId = React.useRef(1);

  const summarize = async (f: File, bullets: number): Promise<void> => {
    setLoading(true);
    setError(null);
    setSaved(null);
    try {
      if (f.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`This document is larger than ${MAX_FILE_MB} MB.`);
      const { docxToSlides } = await import('doc-to-slides');
      const outline = await docxToSlides(await f.arrayBuffer(), { bulletsPerSlide: bullets, fallbackTitle: baseName(f.name) });
      if (outline.slides.length === 0) throw new Error('No text was found in this document.');
      const next = toDeck(outline);
      // Picking again keeps the deck settings the user chose.
      if (deck && f === file) {
        next.title = deck.title;
        next.subtitle = deck.subtitle;
        next.agenda = deck.agenda;
        history.set(next);
      } else {
        history.reset(next);
      }
      setFile(f);
      setSelected(0);
      setAnnouncement(`${outline.slides.length} slides made from ${f.name}.`);
    } catch (err) {
      const message = (err as Error).message;
      setError(/zip|central directory|end of data/i.test(message) ? 'This file could not be read. Is it a Word .docx document?' : message || 'Could not read this document.');
    } finally {
      setLoading(false);
    }
  };

  /** Every change goes through here, so it can be undone. Typing in one field is one step. */
  const update = (fn: (d: Deck) => Deck, typingKey?: string): void => {
    if (!deck) return;
    history.set(fn(deck), typingKey);
    setSaved(null);
  };

  const updateSlide = (index: number, fn: (s: EditSlide) => EditSlide, typingKey?: string): void =>
    update((d) => ({ ...d, slides: d.slides.map((s, i) => (i === index ? fn(s) : s)) }), typingKey);

  const moveSlide = (from: number, to: number): void => {
    if (!deck || to < 0 || to >= deck.slides.length || from === to) return;
    update((d) => ({ ...d, slides: move(d.slides, from, to) }));
    setSelected(to);
    setAnnouncement(`Slide moved to position ${to + 1} of ${deck.slides.length}.`);
  };

  const removeSlide = (index: number): void => {
    if (!deck) return;
    update((d) => ({ ...d, slides: d.slides.filter((_, i) => i !== index) }));
    setSelected(Math.max(0, Math.min(index, deck.slides.length - 2)));
    setAnnouncement('Slide removed. Undo brings it back.');
  };

  const addSlide = (): void => {
    if (!deck) return;
    const at = selected < 0 ? 0 : selected + 1;
    update((d) => ({ ...d, slides: [...d.slides.slice(0, at), newSlide(`new${nextId.current++}`), ...d.slides.slice(at)] }));
    setSelected(at);
    setAnnouncement('Slide added.');
  };

  const undo = (): void => {
    if (!history.canUndo) return;
    history.undo();
    setAnnouncement('Undone.');
  };
  const redo = (): void => {
    if (!history.canRedo) return;
    history.redo();
    setAnnouncement('Redone.');
  };

  // Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z (or Ctrl+Y), except while typing: text boxes keep their own undo.
  const keys = React.useRef({ undo, redo });
  keys.current = { undo, redo };
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || isTextField(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) keys.current.undo();
      else if ((k === 'z' && e.shiftKey) || k === 'y') keys.current.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep the selection valid after undo/redo changes the number of slides.
  React.useEffect(() => {
    if (deck && selected >= deck.slides.length) setSelected(Math.max(0, deck.slides.length - 1));
    if (deck && selected === AGENDA && !deck.agenda) setSelected(COVER);
  }, [deck, selected]);

  const download = async (): Promise<void> => {
    if (!deck) return;
    setBusy(true);
    setError(null);
    try {
      const { buildPptx, PPTX_TYPE } = await import('doc-to-slides');
      const blob = new Blob([await buildPptx(deck, { theme })], { type: PPTX_TYPE });
      const name = `${baseName(file?.name ?? 'presentation')}.pptx`;
      downloadBlob(blob, name);
      setSaved(`${name} · ${formatBytes(blob.size)}`);
    } catch (err) {
      setError((err as Error).message || 'Could not make the presentation.');
    } finally {
      setBusy(false);
    }
  };

  const themeObj = themeById(theme);
  const slide = deck && selected >= 0 ? deck.slides[selected] ?? null : null;
  const offset = deck?.agenda ? 3 : 2; // Slide number of deck.slides[0].
  const view: PreviewView | null = !deck
    ? null
    : slide
      ? { kind: 'slide', slide }
      : selected === AGENDA
        ? { kind: 'agenda', items: agendaItems(deck) }
        : { kind: 'cover', title: deck.title, subtitle: deck.subtitle };

  const listButton = (active: boolean): string =>
    cn(
      'flex w-full items-center gap-2 rounded-btn px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      active ? 'bg-primary/10 font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
    );

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category="documents" categoryLabel="Documents" />

      {error && <ErrorBanner message={error} />}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {!deck ? (
        loading ? (
          <div role="status" className="flex h-64 flex-col items-center justify-center gap-3 rounded-card border border-border bg-card text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Reading the document and picking key points…</span>
          </div>
        ) : (
          <>
            <DropZone
              onFilesAdded={(files) => files[0] && void summarize(files[0], perSlide)}
              acceptedExtensions={ACCEPTED}
              maxFileSizeMB={MAX_FILE_MB}
              multiple={false}
              categoryName="a Word document"
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Each heading becomes a slide, and the most important sentences under it become the bullet points. You can
              change everything before you download. Works best with documents that use heading styles. Your file never
              leaves this device.
            </p>
          </>
        )
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[210px_minmax(0,1fr)_280px]">
          {/* Slide list */}
          <nav aria-label="Slides" className="space-y-2 rounded-card border border-border bg-card p-3 lg:sticky lg:top-4">
            <div className="flex items-center justify-between">
              <h2 className={labelClass}>Slides</h2>
              <div className="flex">
                <Button type="button" variant="ghost" size="iconSm" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={undo}>
                  <Undo2 className="h-4 w-4" />
                </Button>
                <Button type="button" variant="ghost" size="iconSm" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.canRedo} onClick={redo}>
                  <Redo2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <ol className="max-h-[50vh] space-y-0.5 overflow-y-auto lg:max-h-[60vh]">
              <li>
                <button type="button" aria-current={selected === COVER ? 'true' : undefined} onClick={() => setSelected(COVER)} className={listButton(selected === COVER)}>
                  <span className="w-4 shrink-0 text-right font-mono">1</span>
                  <span className="truncate italic">Title slide</span>
                </button>
              </li>
              {deck.agenda && (
                <li>
                  <button type="button" aria-current={selected === AGENDA ? 'true' : undefined} onClick={() => setSelected(AGENDA)} className={listButton(selected === AGENDA)}>
                    <span className="w-4 shrink-0 text-right font-mono">2</span>
                    <span className="truncate italic">Agenda</span>
                  </button>
                </li>
              )}
              {deck.slides.map((s, i) => (
                <li
                  key={s.id}
                  draggable
                  onDragStart={(e) => {
                    setDragFrom(i);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(i));
                  }}
                  onDragOver={(e) => {
                    if (dragFrom === null) return;
                    e.preventDefault();
                    setDragOver(i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFrom !== null) moveSlide(dragFrom, i);
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  className={cn('group flex items-center rounded-btn', dragOver === i && dragFrom !== i && 'ring-2 ring-primary/60', dragFrom === i && 'opacity-50')}
                >
                  <GripVertical aria-hidden className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground/50 group-hover:text-muted-foreground" />
                  <button type="button" aria-current={i === selected ? 'true' : undefined} onClick={() => setSelected(i)} className={listButton(i === selected)}>
                    <span className="w-4 shrink-0 text-right font-mono">{i + offset}</span>
                    <span className="truncate">{s.title || 'Untitled'}</span>
                  </button>
                </li>
              ))}
            </ol>
            <Button type="button" variant="outline" size="sm" className="w-full gap-1.5" onClick={addSlide}>
              <Plus className="h-3.5 w-3.5" />
              Add slide
            </Button>
            <p className="hidden text-[11px] leading-snug text-muted-foreground lg:block">Drag slides to reorder them.</p>
          </nav>

          {/* Selected slide */}
          <section aria-label="Slide editor" className="min-w-0 space-y-4">
            {view && <SlidePreview view={view} theme={themeObj} />}

            {view?.kind === 'cover' && (
              <div className="space-y-4 rounded-card border border-border bg-card p-4">
                <h2 className={labelClass}>Title slide</h2>
                <label className="block space-y-1.5">
                  <span className="text-xs text-muted-foreground">Title</span>
                  <input className={fieldClass} value={deck.title} onChange={(e) => update((d) => ({ ...d, title: e.target.value }), 'deck-title')} />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-muted-foreground">Subtitle (optional)</span>
                  <input className={fieldClass} value={deck.subtitle} placeholder="A date, a team or a one-line summary" onChange={(e) => update((d) => ({ ...d, subtitle: e.target.value }), 'deck-subtitle')} />
                </label>
              </div>
            )}

            {view?.kind === 'agenda' && (
              <div className="space-y-2 rounded-card border border-border bg-card p-4">
                <h2 className={labelClass}>Agenda</h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Lists each section once, from the slide titles. It changes as you rename or reorder slides. Turn it off under
                  Presentation.
                </p>
              </div>
            )}

            {slide && view?.kind === 'slide' && (
              <div className="space-y-4 rounded-card border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className={labelClass}>Slide {selected + offset}</h2>
                  <div className="flex gap-1">
                    <Button type="button" variant="ghost" size="iconSm" aria-label="Move slide up" title="Move slide up" disabled={selected === 0} onClick={() => moveSlide(selected, selected - 1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="iconSm" aria-label="Move slide down" title="Move slide down" disabled={selected === deck.slides.length - 1} onClick={() => moveSlide(selected, selected + 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="iconSm" aria-label="Delete slide" title="Delete slide" disabled={deck.slides.length === 1} onClick={() => removeSlide(selected)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs text-muted-foreground">Title</span>
                  <input
                    className={fieldClass}
                    value={slide.title}
                    onChange={(e) => {
                      const title = e.target.value;
                      // A slide that is a whole section renames its agenda entry too.
                      updateSlide(selected, (s) => ({ ...s, title, section: s.section === s.title || !s.section ? title : s.section }), `title-${slide.id}`);
                    }}
                  />
                </label>

                <fieldset className="space-y-2">
                  <legend className="mb-1.5 text-xs text-muted-foreground">Bullet points</legend>
                  {slide.bullets.length === 0 && <p className="text-xs text-muted-foreground">No bullet points. Add one, or pick from the suggestions below.</p>}
                  {slide.bullets.map((b, bi) => (
                    <div key={bi} className="flex items-start gap-0.5">
                      <AutoText
                        aria-label={`Bullet ${bi + 1}`}
                        value={b}
                        onChange={(e) => updateSlide(selected, (s) => ({ ...s, bullets: s.bullets.map((x, j) => (j === bi ? e.target.value : x)) }), `bullet-${slide.id}-${bi}`)}
                      />
                      <Button type="button" variant="ghost" size="iconSm" aria-label={`Move bullet ${bi + 1} up`} title="Move up" disabled={bi === 0} onClick={() => updateSlide(selected, (s) => ({ ...s, bullets: move(s.bullets, bi, bi - 1) }))}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button type="button" variant="ghost" size="iconSm" aria-label={`Move bullet ${bi + 1} down`} title="Move down" disabled={bi === slide.bullets.length - 1} onClick={() => updateSlide(selected, (s) => ({ ...s, bullets: move(s.bullets, bi, bi + 1) }))}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Remove bullet ${bi + 1}`}
                        title="Remove (it goes back to the suggestions)"
                        onClick={() =>
                          updateSlide(selected, (s) => ({
                            ...s,
                            bullets: s.bullets.filter((_, j) => j !== bi),
                            suggestions: b.trim() ? [b, ...s.suggestions] : s.suggestions,
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => updateSlide(selected, (s) => ({ ...s, bullets: [...s.bullets, ''] }))}>
                    <Plus className="h-3.5 w-3.5" />
                    Add bullet
                  </Button>
                </fieldset>

                {slide.suggestions.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs text-muted-foreground">Other sentences from this section, most important first</h3>
                    <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-btn border border-border">
                      {slide.suggestions.map((sug, si) => (
                        <li key={`${si}-${sug.slice(0, 20)}`} className="flex items-start gap-2 px-2.5 py-1.5">
                          <span className="flex-1 text-xs leading-relaxed text-foreground">{sug}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 shrink-0 gap-1 px-2"
                            aria-label={`Add as a bullet: ${sug}`}
                            onClick={() =>
                              updateSlide(selected, (s) => ({
                                ...s,
                                bullets: [...s.bullets.filter((x) => x.trim()), sug],
                                suggestions: s.suggestions.filter((_, j) => j !== si),
                              }))
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(slide.images.length > 0 || slide.tables.length > 0) && (
                  <fieldset className="space-y-1.5">
                    <legend className="mb-1.5 text-xs text-muted-foreground">Pictures and tables (the first one ticked is shown beside the bullets)</legend>
                    <div className="flex flex-wrap gap-2">
                      {slide.images.map((img, ii) => (
                        <label key={`img${ii}`} className={cn('flex cursor-pointer items-center gap-2 rounded-btn border p-1.5 text-xs', img.include ? 'border-primary' : 'border-border')}>
                          <input
                            type="checkbox"
                            checked={img.include}
                            onChange={(e) => updateSlide(selected, (s) => ({ ...s, images: s.images.map((x, j) => (j === ii ? { ...x, include: e.target.checked } : x)) }))}
                          />
                          <img src={img.src} alt={img.alt || `Picture ${ii + 1}`} className="h-10 w-14 rounded object-contain" />
                        </label>
                      ))}
                      {slide.tables.map((t, ti) => (
                        <label key={`tbl${ti}`} className={cn('flex cursor-pointer items-center gap-2 rounded-btn border px-2 py-1.5 text-xs', t.include ? 'border-primary' : 'border-border')}>
                          <input
                            type="checkbox"
                            checked={t.include}
                            onChange={(e) => updateSlide(selected, (s) => ({ ...s, tables: s.tables.map((x, j) => (j === ti ? { ...x, include: e.target.checked } : x)) }))}
                          />
                          Table: {t.rows[0]?.filter(Boolean).slice(0, 3).join(', ') || `${t.rows.length} rows`}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}

                <label className="block space-y-1.5">
                  <span className="text-xs text-muted-foreground">Speaker notes (the full text of this section)</span>
                  <textarea
                    className={cn(fieldClass, 'min-h-24 text-xs leading-relaxed')}
                    value={slide.notes}
                    onChange={(e) => updateSlide(selected, (s) => ({ ...s, notes: e.target.value }), `notes-${slide.id}`)}
                  />
                </label>
              </div>
            )}
          </section>

          {/* Deck settings and download */}
          <aside className="space-y-4 lg:sticky lg:top-4">
            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className={labelClass}>Presentation</h2>
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Theme</span>
                <div role="group" aria-label="Theme" className="grid grid-cols-3 gap-1.5">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={theme === t.id}
                      onClick={() => setTheme(t.id)}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-btn border p-1.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        theme === t.id ? 'border-primary text-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <span className="flex h-6 w-full items-end rounded-sm border border-border/60 p-1" style={{ background: `#${t.background}` }}>
                        <span className="h-1 w-3 rounded-full" style={{ background: `#${t.accent}` }} />
                      </span>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input type="checkbox" checked={deck.agenda} onChange={(e) => update((d) => ({ ...d, agenda: e.target.checked }))} />
                Agenda slide after the title
              </label>
              <div className="space-y-1.5">
                <label htmlFor="w2p-per-slide" className="text-xs text-muted-foreground">
                  Key points per slide
                </label>
                <div className="flex gap-1.5">
                  <select id="w2p-per-slide" className={cn(fieldClass, 'h-9 py-0')} value={perSlide} onChange={(e) => setPerSlide(Number(e.target.value))}>
                    {BULLET_CHOICES.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" disabled={!file || loading} onClick={() => file && void summarize(file, perSlide)}>
                    {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    Pick again
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">Picking again replaces the slides. Undo brings your edits back.</p>
              </div>
            </div>

            <div className="space-y-3 rounded-card border border-border bg-card p-4">
              <h2 className={labelClass}>Download</h2>
              <p className="text-xs text-muted-foreground">
                {deck.slides.length + offset - 1} slides, including the title{deck.agenda ? ' and agenda' : ''}. Speaker notes are kept.
              </p>
              <Button type="button" className="w-full gap-1.5" disabled={busy} onClick={() => void download()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download .pptx
              </Button>
              {saved && <p className="text-[11px] text-muted-foreground">Saved {saved}</p>}
              <p className="text-[11px] leading-relaxed text-muted-foreground">Opens in PowerPoint, Google Slides and Keynote.</p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full gap-1.5"
                onClick={() => {
                  history.clear();
                  setFile(null);
                  setSaved(null);
                }}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Use a different document
              </Button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
