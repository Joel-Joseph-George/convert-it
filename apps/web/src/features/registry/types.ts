/** The eight tool categories. Labels and order live in `categories.ts`. */
export type Category =
  | 'pdf'
  | 'image'
  | 'media'
  | 'documents'
  | 'data'
  | 'text'
  | 'files'
  | 'utilities';

export type EngineKind = 'browser' | 'server';

export interface ToolOption {
  id: string;
  label: string;
  /**
   * `image`: a picked picture (a logo), held as a data URL; '' means none yet.
   * Never saved to presets or history, like `secret`.
   * `color`: a text box for a CSS colour with a swatch that opens the system colour picker.
   */
  type: 'select' | 'slider' | 'toggle' | 'number' | 'text' | 'image' | 'color';
  default: string | number | boolean;
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  showWhen?: { optionId: string; equals: unknown };
  advanced?: boolean;
  /** Passwords and the like: shown as a password field, never saved to presets or history. */
  secret?: boolean;
}

export interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  /** Main category: the breadcrumb and the icon use it. */
  category: Category;
  /** Other categories the tool is also listed under (PDF to Word is in Documents and PDF). */
  alsoIn?: Category[];
  keywords: string[];
  popular?: boolean;
  inputs: {
    extensions: string[];
    mimeTypes: string[];
    multiple: boolean;
    maxFiles?: number;
  };
  outputs: { value: string; label: string }[];
  options: ToolOption[];
  engine: {
    kind: EngineKind;
    id: string;
  };
  /**
   * Old formats the browser engine can't read (e.g. Word 97 .doc). Files with
   * these extensions are sent to the server instead; everything else stays on
   * the device. The tool still counts as a browser tool.
   */
  serverFallback?: {
    extensions: string[];
  };
  limits: {
    maxFileSizeMB: number;
    maxFiles?: number;
  };
  badge?: 'best-effort';
  notes?: string;
  /**
   * Instant tools: type, paste or open a file and the result shows on the page
   * as you go, with copy and download (word counter, case converter, ...).
   * They have no queue, so they can't be chained. The code lives in
   * `src/tools/instant/`, loaded only when the page opens.
   */
  instant?: {
    /** Placeholder for the text box (or the first one, in 'text-pair' mode). */
    placeholder: string;
    /**
     * What the user gives the tool:
     * - 'text' (default): one text box, or the text of an opened file.
     * - 'text-pair': two text boxes side by side (a diff: before and after).
     * - 'files': one or more files, read as bytes (hash, ZIP, Base64, metadata).
     *   `inputs.extensions` limits the types; empty means any file.
     * - 'text-or-files': a text box, or files instead (Base64 of text or a file).
     * - 'options': no text box; the options are the input (a colour picker).
     */
    input?: 'text' | 'text-pair' | 'files' | 'text-or-files' | 'options';
    /** Labels for the input boxes, e.g. ['Original', 'Changed']. */
    labels?: [string, string?];
    /** Placeholder for the second box in 'text-pair' mode. */
    secondPlaceholder?: string;
  };
  /**
   * The tool has its own page component (tools/pages/<group>.ts) instead of
   * the converter or simple-tool page. It can't be chained after another tool.
   */
  customPage?: boolean;
}
