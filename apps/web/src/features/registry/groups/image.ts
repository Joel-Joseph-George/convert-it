import type { ToolDefinition, ToolOption } from '../types';

/**
 * Registry entries for this group of tools (see groups/index.ts). Only import
 * types here: vite.config.ts reads the registry at build time.
 */

const PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif', 'gif', 'bmp'];
const PHOTO_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
  'image/gif',
  'image/bmp',
];

const ICON_BACKGROUND: ToolOption[] = [
  {
    id: 'background',
    label: 'Background',
    type: 'select',
    default: 'transparent',
    choices: [
      { value: 'transparent', label: 'Transparent' },
      { value: 'white', label: 'White' },
      { value: 'black', label: 'Black' },
      { value: 'custom', label: 'Custom colour' },
    ],
  },
  {
    id: 'customBackground',
    label: 'Background colour (hex)',
    type: 'text',
    default: '#0f172a',
    showWhen: { optionId: 'background', equals: 'custom' },
  },
  { id: 'padding', label: 'Padding', type: 'slider', default: 0, min: 0, max: 30, step: 1 },
];

export const TOOLS: ToolDefinition[] = [
  {
    id: 'exif-viewer',
    name: 'Image metadata viewer',
    description: 'See the camera, date and GPS location saved in a photo, and get a clean copy to share.',
    category: 'image',
    keywords: [
      'exif', 'metadata', 'viewer', 'reader', 'camera', 'lens', 'gps', 'location', 'iso',
      'aperture', 'shutter', 'date taken', 'photo info', 'image info', 'properties',
      'remove metadata', 'strip exif', 'remove location', 'share photo', 'privacy',
    ],
    inputs: {
      extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'tif', 'tiff', 'avif'],
      mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/tiff', 'image/avif'],
      multiple: true,
      maxFiles: 20,
    },
    outputs: [{ value: 'csv', label: 'CSV' }],
    options: [
      {
        id: 'removeMetadata',
        label: 'Also make a copy without metadata (for sharing)',
        type: 'toggle',
        default: true,
      },
    ],
    engine: { kind: 'browser', id: 'instant' },
    instant: { placeholder: '', input: 'files' },
    limits: { maxFileSizeMB: 100, maxFiles: 20 },
    notes: 'The map link only opens OpenStreetMap when you click it. Nothing is looked up.',
  },
  {
    id: 'redact-image',
    name: 'Redact image',
    description: 'Blur, pixelate or black out faces, number plates and text in a photo.',
    category: 'image',
    keywords: [
      'redact', 'blur', 'pixelate', 'censor', 'hide', 'black out', 'mosaic', 'face', 'license plate',
      'number plate', 'privacy', 'anonymize', 'screenshot',
    ],
    inputs: { extensions: PHOTO_EXTENSIONS, mimeTypes: PHOTO_MIMES, multiple: false, maxFiles: 1 },
    outputs: [
      { value: 'jpg', label: 'JPG' },
      { value: 'png', label: 'PNG' },
      { value: 'webp', label: 'WEBP' },
    ],
    options: [],
    engine: { kind: 'browser', id: 'image-editor' },
    customPage: true,
    limits: { maxFileSizeMB: 50, maxFiles: 1 },
  },
  {
    id: 'image-watermark',
    name: 'Watermark image',
    description: 'Add a text or logo watermark to photos: in a corner, the centre, or tiled.',
    category: 'image',
    keywords: ['watermark', 'copyright', 'text', 'stamp', 'brand', 'protect', 'overlay', 'logo', 'photo'],
    inputs: { extensions: PHOTO_EXTENSIONS, mimeTypes: PHOTO_MIMES, multiple: true, maxFiles: 50 },
    outputs: [
      { value: 'same', label: 'Same format' },
      { value: 'jpg', label: 'JPG' },
      { value: 'png', label: 'PNG' },
      { value: 'webp', label: 'WEBP' },
    ],
    options: [
      {
        id: 'mark',
        label: 'Watermark type',
        type: 'select',
        default: 'text',
        choices: [
          { value: 'text', label: 'Text' },
          { value: 'logo', label: 'Logo or image' },
        ],
      },
      { id: 'logo', label: 'Logo image', type: 'image', default: '', showWhen: { optionId: 'mark', equals: 'logo' } },
      { id: 'text', label: 'Watermark text', type: 'text', default: '© Your name', showWhen: { optionId: 'mark', equals: 'text' } },
      {
        id: 'position',
        label: 'Position',
        type: 'select',
        default: 'bottom-right',
        choices: [
          { value: 'bottom-right', label: 'Bottom right' },
          { value: 'bottom-left', label: 'Bottom left' },
          { value: 'top-right', label: 'Top right' },
          { value: 'top-left', label: 'Top left' },
          { value: 'center', label: 'Centre' },
          { value: 'tiled', label: 'Tiled diagonally' },
        ],
      },
      { id: 'size', label: 'Text size (of the image)', type: 'slider', default: 5, min: 1, max: 30, step: 1, showWhen: { optionId: 'mark', equals: 'text' } },
      {
        id: 'logoScale',
        label: 'Logo width (of the image)',
        type: 'slider',
        default: 20,
        min: 2,
        max: 100,
        step: 1,
        showWhen: { optionId: 'mark', equals: 'logo' },
      },
      { id: 'opacity', label: 'Opacity', type: 'slider', default: 50, min: 5, max: 100, step: 5 },
      {
        id: 'color',
        label: 'Colour',
        showWhen: { optionId: 'mark', equals: 'text' },
        type: 'select',
        default: 'white',
        choices: [
          { value: 'white', label: 'White' },
          { value: 'black', label: 'Black' },
          { value: 'gray', label: 'Grey' },
          { value: 'red', label: 'Red' },
          { value: 'custom', label: 'Custom' },
        ],
      },
      {
        id: 'customColor',
        label: 'Text colour (hex)',
        type: 'text',
        default: '#ff8800',
        showWhen: { optionId: 'color', equals: 'custom' },
      },
      { id: 'margin', label: 'Margin from the edge', type: 'slider', default: 3, min: 0, max: 20, step: 1 },
    ],
    notes: 'Same format keeps JPG, PNG and WebP as they are; HEIC and others are saved as JPG. Saved images have no metadata.',
    engine: { kind: 'browser', id: 'image-watermark' },
    limits: { maxFileSizeMB: 50, maxFiles: 50 },
  },
  {
    id: 'favicon-generator',
    name: 'Favicon generator',
    description: 'Make favicon.ico, app icons and a web manifest for your website from one image.',
    category: 'image',
    alsoIn: ['utilities'],
    keywords: [
      'favicon', 'ico', 'icon', 'website', 'apple touch icon', 'android', 'manifest', 'webmanifest',
      'pwa', 'site icon', 'browser tab',
    ],
    inputs: {
      extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'bmp', 'avif'],
      mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif', 'image/bmp', 'image/avif'],
      multiple: false,
      maxFiles: 1,
    },
    outputs: [{ value: 'zip', label: 'ZIP' }],
    options: [
      ...ICON_BACKGROUND,
      { id: 'appName', label: 'Site name (for the manifest)', type: 'text', default: 'My site', advanced: true },
    ],
    notes:
      'The ZIP has favicon.ico (16, 32, 48), PNG icons (16, 32, 180, 192, 512), site.webmanifest and the HTML tags to paste. A square image of at least 512 × 512 works best. The Apple icon gets white behind it when the background is transparent.',
    engine: { kind: 'browser', id: 'image-favicon' },
    limits: { maxFileSizeMB: 25, maxFiles: 1 },
  },
  {
    id: 'image-to-ico',
    name: 'Image to ICO',
    description: 'Turn a PNG, JPG or SVG into a Windows .ico icon with several sizes.',
    category: 'image',
    alsoIn: ['utilities'],
    keywords: ['ico', 'icon', 'png to ico', 'jpg to ico', 'svg to ico', 'windows icon', 'favicon', 'convert'],
    inputs: {
      extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'bmp', 'avif'],
      mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif', 'image/bmp', 'image/avif'],
      multiple: true,
      maxFiles: 20,
    },
    outputs: [{ value: 'ico', label: 'ICO' }],
    options: [
      { id: 'size16', label: '16 × 16', type: 'toggle', default: true },
      { id: 'size24', label: '24 × 24', type: 'toggle', default: false },
      { id: 'size32', label: '32 × 32', type: 'toggle', default: true },
      { id: 'size48', label: '48 × 48', type: 'toggle', default: true },
      { id: 'size64', label: '64 × 64', type: 'toggle', default: false },
      { id: 'size128', label: '128 × 128', type: 'toggle', default: false },
      { id: 'size256', label: '256 × 256', type: 'toggle', default: true },
      ...ICON_BACKGROUND.map((o) => ({ ...o, advanced: true })),
    ],
    notes: 'Each size is stored as a PNG inside the icon. If no size is picked, 16, 32, 48 and 256 are used.',
    engine: { kind: 'browser', id: 'image-ico' },
    limits: { maxFileSizeMB: 25, maxFiles: 20 },
  },
  {
    id: 'signature-extractor',
    name: 'Signature extractor',
    description: 'Turn a photo of your signature on paper into a transparent PNG.',
    category: 'image',
    keywords: [
      'signature', 'transparent', 'png', 'remove background', 'sign', 'ink', 'scan', 'cut out',
      'e-signature', 'digital signature', 'paper',
    ],
    inputs: { extensions: PHOTO_EXTENSIONS, mimeTypes: PHOTO_MIMES, multiple: true, maxFiles: 20 },
    outputs: [{ value: 'png', label: 'PNG' }],
    options: [
      {
        id: 'ink',
        label: 'Ink colour',
        type: 'select',
        default: 'original',
        choices: [
          { value: 'original', label: 'Keep original' },
          { value: 'black', label: 'Black' },
          { value: 'blue', label: 'Blue' },
        ],
      },
      { id: 'strength', label: 'Cleanup strength', type: 'slider', default: 50, min: 0, max: 100, step: 5 },
    ],
    notes:
      'Use dark ink on plain paper, photographed close up. Raise the strength to remove shadows and smudges; lower it if thin strokes disappear.',
    engine: { kind: 'browser', id: 'image-signature' },
    limits: { maxFileSizeMB: 25, maxFiles: 20 },
  },
];

/** Browser engine ids these tools use (engines/groups/image.ts loads them). */
export const ENGINE_IDS: string[] = ['image-watermark', 'image-favicon', 'image-ico', 'image-signature'];
