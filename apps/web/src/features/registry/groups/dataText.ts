import type { ToolDefinition } from '../types';

/**
 * Registry entries for this group of tools (see groups/index.ts). Only import
 * types here: vite.config.ts reads the registry at build time.
 */

const INDENT_CHOICES = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
  { value: 'tab', label: 'Tab' },
];

const TEXT_FILES = ['txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json', 'yaml', 'yml', 'xml', 'html', 'htm', 'css', 'js', 'ts', 'ini', 'conf'];
const TEXT_MIME = ['text/plain', 'text/markdown', 'text/csv', 'application/json', 'application/yaml', 'text/xml', 'text/html'];

export const TOOLS: ToolDefinition[] = [
  {
    id: 'json-formatter',
    name: 'JSON Formatter',
    description: 'Check, pretty-print or minify JSON and browse it as a tree. Shows the line and column of any error.',
    category: 'data',
    alsoIn: ['text'],
    keywords: ['json', 'format', 'formatter', 'beautify', 'pretty print', 'prettify', 'validate', 'validator', 'lint', 'minify', 'compact', 'tree', 'viewer', 'syntax error'],
    inputs: {
      extensions: ['json', 'geojson', 'txt'],
      mimeTypes: ['application/json', 'application/geo+json', 'text/plain'],
      multiple: false,
      maxFiles: 1,
    },
    outputs: [{ value: 'json', label: 'JSON' }],
    options: [
      {
        id: 'mode',
        label: 'Output',
        type: 'select',
        default: 'format',
        choices: [
          { value: 'format', label: 'Pretty-print' },
          { value: 'minify', label: 'Minify' },
        ],
      },
      { id: 'indent', label: 'Indent', type: 'select', default: '2', choices: INDENT_CHOICES, showWhen: { optionId: 'mode', equals: 'format' } },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 20, maxFiles: 1 },
    instant: { placeholder: 'Paste JSON here, or open a .json file…' },
  },
  {
    id: 'yaml-json',
    name: 'YAML ⇄ JSON',
    description: 'Convert YAML to JSON or JSON to YAML. The direction is detected for you.',
    category: 'data',
    alsoIn: ['text'],
    keywords: ['yaml', 'yml', 'json', 'convert', 'yaml to json', 'json to yaml', 'config', 'kubernetes', 'docker compose', 'openapi'],
    inputs: {
      extensions: ['yaml', 'yml', 'json', 'txt'],
      mimeTypes: ['application/yaml', 'text/yaml', 'application/json', 'text/plain'],
      multiple: false,
      maxFiles: 1,
    },
    outputs: [
      { value: 'json', label: 'JSON' },
      { value: 'yaml', label: 'YAML' },
    ],
    options: [
      {
        id: 'direction',
        label: 'Direction',
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: 'Detect automatically' },
          { value: 'yaml-to-json', label: 'YAML → JSON' },
          { value: 'json-to-yaml', label: 'JSON → YAML' },
        ],
      },
      { id: 'indent', label: 'Indent', type: 'select', default: '2', choices: INDENT_CHOICES },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 10, maxFiles: 1 },
    instant: { placeholder: 'Paste YAML or JSON here, or open a file…' },
  },
  {
    id: 'text-diff',
    name: 'Text Diff',
    description: 'Compare two texts and see what was added and removed, by line, word or character.',
    category: 'text',
    keywords: ['diff', 'compare', 'difference', 'changes', 'text compare', 'checker', 'side by side', 'before after', 'revision', 'merge'],
    inputs: { extensions: TEXT_FILES, mimeTypes: TEXT_MIME, multiple: false, maxFiles: 1 },
    outputs: [{ value: 'txt', label: 'Text' }],
    options: [
      {
        id: 'mode',
        label: 'Compare by',
        type: 'select',
        default: 'lines',
        choices: [
          { value: 'lines', label: 'Lines' },
          { value: 'words', label: 'Words' },
          { value: 'chars', label: 'Characters' },
        ],
      },
      { id: 'ignoreCase', label: 'Ignore case', type: 'toggle', default: false },
      { id: 'ignoreWhitespace', label: 'Ignore whitespace', type: 'toggle', default: false },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 5, maxFiles: 1 },
    instant: {
      input: 'text-pair',
      labels: ['Before', 'After'],
      placeholder: 'Paste the original text…',
      secondPlaceholder: 'Paste the changed text…',
    },
  },
  {
    id: 'text-cleaner',
    name: 'Text Cleaner',
    description: 'Trim lines, remove empty or duplicate lines, collapse spaces, sort lines and fix line endings.',
    category: 'text',
    keywords: ['clean', 'trim', 'whitespace', 'remove empty lines', 'blank lines', 'duplicate lines', 'dedupe', 'unique', 'sort lines', 'alphabetical', 'line endings', 'crlf', 'lf', 'spaces'],
    inputs: { extensions: TEXT_FILES, mimeTypes: TEXT_MIME, multiple: false, maxFiles: 1 },
    outputs: [{ value: 'txt', label: 'Text' }],
    options: [
      { id: 'trimLines', label: 'Trim spaces at line ends', type: 'toggle', default: true },
      { id: 'removeEmpty', label: 'Remove empty lines', type: 'toggle', default: true },
      { id: 'collapseSpaces', label: 'Collapse repeated spaces', type: 'toggle', default: false },
      { id: 'dedupe', label: 'Remove duplicate lines', type: 'toggle', default: false },
      {
        id: 'sort',
        label: 'Sort lines',
        type: 'select',
        default: 'none',
        choices: [
          { value: 'none', label: 'Keep order' },
          { value: 'asc', label: 'A to Z' },
          { value: 'desc', label: 'Z to A' },
        ],
      },
      {
        id: 'lineEndings',
        label: 'Line endings',
        type: 'select',
        default: 'keep',
        choices: [
          { value: 'keep', label: 'Keep as they are' },
          { value: 'lf', label: 'LF (macOS, Linux)' },
          { value: 'crlf', label: 'CRLF (Windows)' },
          { value: 'cr', label: 'CR (classic Mac)' },
        ],
      },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 10, maxFiles: 1 },
    instant: { placeholder: 'Paste the text to clean up, or open a text file…' },
  },
  {
    id: 'data-viewer',
    name: 'CSV & Excel Viewer',
    description: 'Open a CSV or Excel file as a table. Sort, filter and see stats for each column.',
    category: 'data',
    alsoIn: ['documents'],
    keywords: ['csv', 'tsv', 'excel', 'xlsx', 'xls', 'viewer', 'open', 'view', 'spreadsheet', 'table', 'sort', 'filter', 'statistics', 'stats', 'preview'],
    inputs: {
      extensions: ['csv', 'tsv', 'xlsx', 'xls'],
      mimeTypes: [
        'text/csv',
        'text/tab-separated-values',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
      ],
      multiple: false,
      maxFiles: 1,
    },
    outputs: [{ value: 'table', label: 'Table' }],
    options: [],
    engine: { kind: 'browser', id: 'sheetjs-data' },
    limits: { maxFileSizeMB: 50, maxFiles: 1 },
    customPage: true,
  },
  {
    id: 'epub-converter',
    name: 'EPUB Converter',
    description: 'Turn EPUB e-books into Markdown, HTML or PDF, chapters in reading order, pictures included.',
    category: 'documents',
    alsoIn: ['text'],
    keywords: ['epub', 'ebook', 'e-book', 'book', 'kindle', 'novel', 'markdown', 'html', 'pdf', 'convert', 'read', 'gutenberg'],
    inputs: { extensions: ['epub'], mimeTypes: ['application/epub+zip'], multiple: true, maxFiles: 10 },
    outputs: [
      { value: 'md', label: 'Markdown' },
      { value: 'html', label: 'HTML' },
      { value: 'pdf', label: 'PDF' },
    ],
    options: [
      {
        id: 'paper',
        label: 'Paper size (PDF)',
        type: 'select',
        default: 'a4',
        advanced: true,
        choices: [
          { value: 'a4', label: 'A4' },
          { value: 'letter', label: 'US Letter' },
        ],
      },
      {
        id: 'font',
        label: 'Typeface (PDF)',
        type: 'select',
        default: 'serif',
        advanced: true,
        choices: [
          { value: 'serif', label: 'Serif' },
          { value: 'sans', label: 'Sans serif' },
        ],
      },
    ],
    notes: 'Markdown with pictures comes as a ZIP with an images folder. E-books with DRM cannot be opened.',
    engine: { kind: 'browser', id: 'epub' },
    limits: { maxFileSizeMB: 100, maxFiles: 10 },
  },
  {
    id: 'markdown-to-epub',
    name: 'Markdown to EPUB',
    description: 'Make an EPUB e-book from Markdown. Each top-level heading starts a chapter.',
    category: 'documents',
    alsoIn: ['text'],
    keywords: ['markdown', 'md', 'epub', 'ebook', 'e-book', 'book', 'publish', 'kindle', 'reader', 'convert'],
    inputs: { extensions: ['md', 'markdown', 'txt'], mimeTypes: ['text/markdown', 'text/plain'], multiple: true, maxFiles: 10 },
    outputs: [{ value: 'epub', label: 'EPUB' }],
    options: [
      { id: 'title', label: 'Book title (default: first heading)', type: 'text', default: '' },
      { id: 'author', label: 'Author', type: 'text', default: '' },
      { id: 'language', label: 'Language code, e.g. en, fr, ja', type: 'text', default: 'en', advanced: true },
    ],
    engine: { kind: 'browser', id: 'markdown-epub' },
    limits: { maxFileSizeMB: 20, maxFiles: 10 },
  },
];

/** Browser engine ids these tools use (engines/groups/dataText.ts loads them). */
export const ENGINE_IDS: string[] = ['epub', 'markdown-epub'];
