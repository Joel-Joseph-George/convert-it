/**
 * Instant (simple) tools: the page passes in what the user gave it (typed text,
 * the text of an opened file, two texts, or files) plus the tool's options, and
 * shows what comes back. See `instant.input` in the registry types.
 */
export type InstantOptions = Record<string, string | number | boolean>;

export interface InstantInput {
  text: string;
  /** Name of the file the text came from, for naming downloads. */
  fileName?: string;
  /** The second text box, in 'text-pair' mode. */
  text2?: string;
  /** Chosen files, in 'files' and 'text-or-files' modes. */
  files?: File[];
}

export type InstantOutput =
  /** A block of text with Copy (and Download when `filename` is set). */
  | { kind: 'text'; label: string; text: string; filename?: string; mime?: string }
  /** Label/value pairs shown as a grid, e.g. word and character counts. */
  | { kind: 'stats'; items: { label: string; value: string }[] }
  /** A file to download, e.g. a ZIP or a decoded Base64 file. */
  | { kind: 'file'; label: string; blob: Blob; filename: string; detail?: string }
  /** An image with a preview and Download, e.g. a QR code. */
  | { kind: 'image'; label: string; blob: Blob; filename: string; alt: string }
  /** Rows and columns, e.g. ZIP contents or photo metadata. Download as CSV when `filename` is set. */
  | { kind: 'table'; label: string; columns: string[]; rows: string[][]; filename?: string }
  /** Added and removed parts of a text, from the `diff` package. */
  | { kind: 'diff'; label: string; parts: { value: string; added?: boolean; removed?: boolean }[] }
  /** Parsed JSON shown as a tree that opens and closes. */
  | { kind: 'tree'; label: string; value: unknown }
  /** A short note: valid, invalid, nothing found… */
  | { kind: 'message'; tone: 'ok' | 'error' | 'info'; text: string }
  /** Colour swatches, each with its hex and RGB values to copy. */
  | { kind: 'palette'; label: string; colors: { hex: string; rgb: string; share: number }[] }
  /**
   * One colour: a swatch and its values in each format, each with Copy. With
   * `sample`, a line of text in `color` on `sample.background` shows the contrast.
   */
  | { kind: 'color'; label: string; color: string; values: [string, string][]; sample?: { background: string } }
  /** A link that opens in a new tab, e.g. a photo's location on a map. Only https links are shown. */
  | { kind: 'link'; label: string; text: string; href: string };

export interface InstantTool {
  run: (input: InstantInput, options: InstantOptions) => InstantOutput[] | Promise<InstantOutput[]>;
}

/** Base name for downloads: the opened file's name without its extension, or a fallback. */
export function baseName(input: InstantInput, fallback: string): string {
  const name = input.fileName ?? input.files?.[0]?.name;
  if (!name) return fallback;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** "1.2 MB" style sizes for result details. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
