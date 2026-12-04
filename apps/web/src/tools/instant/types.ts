/**
 * Instant tools: the page passes in what the user typed (or the text of the
 * file they opened) plus the tool's options, and shows what comes back.
 */
export type InstantOptions = Record<string, string | number | boolean>;

export interface InstantInput {
  text: string;
  /** Name of the file the text came from, for naming downloads. */
  fileName?: string;
}

export type InstantOutput =
  /** A block of text with Copy (and Download when `filename` is set). */
  | { kind: 'text'; label: string; text: string; filename?: string; mime?: string }
  /** Label/value pairs shown as a grid, e.g. word and character counts. */
  | { kind: 'stats'; items: { label: string; value: string }[] };

export interface InstantTool {
  run: (input: InstantInput, options: InstantOptions) => InstantOutput[] | Promise<InstantOutput[]>;
}

/** Base name for downloads: the opened file's name without its extension, or a fallback. */
export function baseName(input: InstantInput, fallback: string): string {
  if (!input.fileName) return fallback;
  const dot = input.fileName.lastIndexOf('.');
  return dot > 0 ? input.fileName.slice(0, dot) : input.fileName;
}
