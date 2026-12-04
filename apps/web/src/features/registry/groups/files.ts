import type { ToolDefinition } from '../types';

/**
 * Registry entries for this group of tools (see groups/index.ts). Only import
 * types here: vite.config.ts reads the registry at build time.
 */

/** Tools that take any file (ZIP, checksum, Base64): an empty list accepts everything. */
const ANY_FILE: string[] = [];

export const TOOLS: ToolDefinition[] = [
  {
    id: 'create-zip',
    name: 'Create ZIP',
    description: 'Put several files into one ZIP archive.',
    category: 'files',
    keywords: ['zip', 'create zip', 'compress', 'archive', 'bundle', 'combine files', 'package', 'make zip'],
    inputs: { extensions: ANY_FILE, mimeTypes: [], multiple: true, maxFiles: 500 },
    outputs: [{ value: 'zip', label: 'ZIP' }],
    options: [],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 1024, maxFiles: 500 },
    instant: { input: 'files', placeholder: 'Add the files to zip' },
  },
  {
    id: 'extract-zip',
    name: 'Extract ZIP',
    description: 'Open a ZIP archive, see what’s inside and download the files.',
    category: 'files',
    keywords: ['unzip', 'extract', 'zip', 'open zip', 'decompress', 'unpack', 'archive', 'zip viewer', 'contents'],
    inputs: { extensions: ['zip'], mimeTypes: ['application/zip', 'application/x-zip-compressed'], multiple: false, maxFiles: 1 },
    outputs: [{ value: 'files', label: 'Files' }],
    options: [],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 500, maxFiles: 1 },
    instant: { input: 'files', placeholder: 'Add a .zip file' },
  },
  {
    id: 'file-hash',
    name: 'File Hash & Checksum',
    description: 'Get the SHA-256, SHA-1 or SHA-512 hash of files and check them against an expected value.',
    category: 'files',
    keywords: ['hash', 'checksum', 'sha256', 'sha-256', 'sha1', 'sha-1', 'sha512', 'sha-512', 'verify', 'integrity', 'digest', 'fingerprint', 'download check'],
    inputs: { extensions: ANY_FILE, mimeTypes: [], multiple: true, maxFiles: 50 },
    outputs: [{ value: 'txt', label: 'Text' }],
    options: [
      {
        id: 'algorithm',
        label: 'Algorithm',
        type: 'select',
        default: 'all',
        choices: [
          { value: 'all', label: 'All (SHA-256, SHA-1, SHA-512)' },
          { value: 'SHA-256', label: 'SHA-256' },
          { value: 'SHA-1', label: 'SHA-1' },
          { value: 'SHA-512', label: 'SHA-512' },
        ],
      },
      { id: 'expected', label: 'Expected hash (optional)', type: 'text', default: '' },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 1024, maxFiles: 50 },
    instant: { input: 'files', placeholder: 'Add files to hash' },
  },
  {
    id: 'qr-code',
    name: 'QR Code Generator',
    description: 'Make a QR code for a link, text, Wi-Fi network or contact card. Download it as PNG or SVG.',
    category: 'utilities',
    keywords: ['qr', 'qr code', 'generator', 'barcode', 'link', 'url', 'wifi', 'wi-fi', 'vcard', 'contact', 'business card', 'scan'],
    inputs: { extensions: ['txt'], mimeTypes: ['text/plain'], multiple: false, maxFiles: 1 },
    outputs: [
      { value: 'png', label: 'PNG' },
      { value: 'svg', label: 'SVG' },
    ],
    options: [
      {
        id: 'type',
        label: 'Content',
        type: 'select',
        default: 'text',
        choices: [
          { value: 'text', label: 'Link or text' },
          { value: 'wifi', label: 'Wi-Fi network' },
          { value: 'contact', label: 'Contact card' },
        ],
      },
      { id: 'ssid', label: 'Network name (SSID)', type: 'text', default: '', showWhen: { optionId: 'type', equals: 'wifi' } },
      { id: 'wifiPassword', label: 'Wi-Fi password', type: 'text', default: '', secret: true, showWhen: { optionId: 'type', equals: 'wifi' } },
      {
        id: 'encryption',
        label: 'Security',
        type: 'select',
        default: 'WPA',
        choices: [
          { value: 'WPA', label: 'WPA / WPA2 / WPA3' },
          { value: 'WEP', label: 'WEP' },
          { value: 'nopass', label: 'None (open network)' },
        ],
        showWhen: { optionId: 'type', equals: 'wifi' },
      },
      { id: 'hidden', label: 'Hidden network', type: 'toggle', default: false, showWhen: { optionId: 'type', equals: 'wifi' } },
      { id: 'contactName', label: 'Name', type: 'text', default: '', showWhen: { optionId: 'type', equals: 'contact' } },
      { id: 'phone', label: 'Phone', type: 'text', default: '', showWhen: { optionId: 'type', equals: 'contact' } },
      { id: 'email', label: 'Email', type: 'text', default: '', showWhen: { optionId: 'type', equals: 'contact' } },
      { id: 'organisation', label: 'Organisation', type: 'text', default: '', showWhen: { optionId: 'type', equals: 'contact' } },
      {
        id: 'size',
        label: 'Size',
        type: 'select',
        default: '512',
        choices: [
          { value: '256', label: '256 × 256 px' },
          { value: '512', label: '512 × 512 px' },
          { value: '1024', label: '1024 × 1024 px' },
          { value: '2048', label: '2048 × 2048 px' },
        ],
      },
      {
        id: 'errorCorrection',
        label: 'Error correction',
        type: 'select',
        default: 'M',
        choices: [
          { value: 'L', label: 'Low (7%)' },
          { value: 'M', label: 'Medium (15%)' },
          { value: 'Q', label: 'Quartile (25%)' },
          { value: 'H', label: 'High (30%)' },
        ],
        advanced: true,
      },
      { id: 'foreground', label: 'Foreground colour (hex)', type: 'text', default: '#000000', advanced: true },
      { id: 'background', label: 'Background colour (hex)', type: 'text', default: '#ffffff', advanced: true },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 1, maxFiles: 1 },
    instant: { placeholder: 'Type a link or text. For Wi-Fi or a contact, pick it under Content and fill in the options.' },
  },
  {
    id: 'base64',
    name: 'Base64 Encode & Decode',
    description: 'Encode text or files to Base64, or decode Base64 back to text or a file. Supports URL-safe Base64 and data: URLs.',
    category: 'utilities',
    keywords: ['base64', 'encode', 'decode', 'b64', 'data url', 'data uri', 'url-safe', 'base64url', 'image to base64', 'base64 to image', 'binary'],
    inputs: { extensions: ANY_FILE, mimeTypes: [], multiple: true, maxFiles: 20 },
    outputs: [{ value: 'txt', label: 'Text' }],
    options: [
      {
        id: 'mode',
        label: 'Mode',
        type: 'select',
        default: 'encode',
        choices: [
          { value: 'encode', label: 'Encode to Base64' },
          { value: 'decode', label: 'Decode from Base64' },
        ],
      },
      { id: 'urlSafe', label: 'URL-safe (- and _, no padding)', type: 'toggle', default: false, showWhen: { optionId: 'mode', equals: 'encode' } },
      { id: 'dataUrl', label: 'As a data: URL', type: 'toggle', default: false, showWhen: { optionId: 'mode', equals: 'encode' } },
    ],
    engine: { kind: 'browser', id: 'instant' },
    limits: { maxFileSizeMB: 25, maxFiles: 20 },
    instant: { input: 'text-or-files', placeholder: 'Type text to encode, or paste Base64 or a data: URL to decode…' },
  },
];

/** Browser engine ids these tools use (engines/groups/files.ts loads them). */
export const ENGINE_IDS: string[] = [];
