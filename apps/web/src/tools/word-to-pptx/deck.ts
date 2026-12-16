import type { Slide, SlideImage, SlideOutline, SlideTable } from 'doc-to-slides';

/** A slide as the editor holds it: pictures and tables can be left out. */
export interface EditSlide extends Omit<Slide, 'images' | 'tables'> {
  images: (SlideImage & { include: boolean })[];
  tables: (SlideTable & { include: boolean })[];
}

export interface Deck {
  title: string;
  subtitle: string;
  /** Add a slide after the title that lists the sections. */
  agenda: boolean;
  slides: EditSlide[];
}

/** Up to 7 sections in one column; more go in two. */
export function agendaColumns(items: string[]): string[][] {
  if (items.length <= 7) return [items];
  const half = Math.ceil(items.length / 2);
  return [items.slice(0, half), items.slice(half)];
}

/** Agenda entries: each section once, in slide order (a split section is listed once). */
export function agendaItems(deck: Deck): string[] {
  const items: string[] = [];
  for (const s of deck.slides) {
    const name = (s.section || s.title).trim();
    if (name && !items.includes(name)) items.push(name);
  }
  return items;
}

export type ThemeId = 'light' | 'dark' | 'warm';

export interface Theme {
  id: ThemeId;
  label: string;
  /** Hex colours without '#', as pptxgenjs wants them. */
  background: string;
  title: string;
  text: string;
  accent: string;
}

const LIGHT: Theme = { id: 'light', label: 'Light', background: 'FFFFFF', title: '111827', text: '374151', accent: '0F766E' };

export const THEMES: Theme[] = [
  LIGHT,
  { id: 'dark', label: 'Dark', background: '111827', title: 'F9FAFB', text: 'D1D5DB', accent: '5EEAD4' },
  { id: 'warm', label: 'Warm', background: 'FAF7F2', title: '3F2A1E', text: '5B4636', accent: 'C2410C' },
];

export function themeById(id: ThemeId): Theme {
  return THEMES.find((t) => t.id === id) ?? LIGHT;
}

/** Pictures are shown by default; a table only when the slide has no picture. */
export function toDeck(outline: SlideOutline): Deck {
  return {
    title: outline.title,
    subtitle: outline.subtitle,
    agenda: outline.slides.length >= 4,
    slides: outline.slides.map((s) => ({
      ...s,
      images: s.images.map((img, i) => ({ ...img, include: i === 0 })),
      tables: s.tables.map((t, i) => ({ ...t, include: i === 0 && s.images.length === 0 })),
    })),
  };
}

/** What sits beside the bullets: the first included picture, else the first included table. */
export function slideMedia(slide: EditSlide): { image?: SlideImage; table?: SlideTable } {
  const image = slide.images.find((i) => i.include);
  if (image) return { image };
  const table = slide.tables.find((t) => t.include);
  return table ? { table } : {};
}

/** Bullet text size in points, smaller when a slide carries a lot of text. */
export function bulletFontSize(bullets: string[], narrow: boolean): number {
  const chars = bullets.join(' ').length * (narrow ? 1.6 : 1);
  if (chars < 260) return 24;
  if (chars < 420) return 20;
  if (chars < 640) return 18;
  return 16;
}

export function newSlide(id: string): EditSlide {
  return { id, title: 'New slide', section: '', bullets: [''], suggestions: [], images: [], tables: [], notes: '' };
}
