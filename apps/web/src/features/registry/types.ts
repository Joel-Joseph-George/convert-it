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
  type: 'select' | 'slider' | 'toggle' | 'number' | 'text';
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
    /** Placeholder for the text box. */
    placeholder: string;
  };
}
