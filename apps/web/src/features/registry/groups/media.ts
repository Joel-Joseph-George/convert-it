import type { ToolDefinition } from '../types';

/**
 * Registry entries for this group of tools (see groups/index.ts). Only import
 * types here: vite.config.ts reads the registry at build time.
 */
const VIDEO_INPUT = {
  extensions: ['mp4', 'webm', 'mov', 'mkv', 'm4v'],
  mimeTypes: ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska', 'video/x-m4v'],
  multiple: false,
  maxFiles: 1,
};

export const TOOLS: ToolDefinition[] = [
  {
    id: 'trim-video',
    name: 'Trim Video',
    description: 'Cut a clip out of a video. Keeps the original quality by default.',
    category: 'media',
    keywords: ['trim', 'cut', 'clip', 'video', 'shorten', 'split', 'crop length', 'mp4', 'webm', 'start', 'end'],
    inputs: VIDEO_INPUT,
    outputs: [{ value: 'video', label: 'Same as input' }],
    options: [],
    engine: { kind: 'browser', id: 'media-trim' },
    limits: { maxFileSizeMB: 2000, maxFiles: 1 },
    customPage: true,
  },
  {
    id: 'compress-video',
    name: 'Compress Video',
    description: 'Make a video smaller: aim for a file size or pick a quality, and lower the resolution.',
    category: 'media',
    keywords: ['compress', 'video', 'smaller', 'reduce', 'size', 'shrink', 'mb', 'email', 'discord', 'whatsapp', '720p', '480p', 'bitrate', 'mp4'],
    inputs: VIDEO_INPUT,
    outputs: [{ value: 'video', label: 'Same as input' }],
    options: [],
    engine: { kind: 'browser', id: 'media-compress' },
    limits: { maxFileSizeMB: 2000, maxFiles: 1 },
    customPage: true,
  },
  {
    id: 'trim-audio',
    name: 'Trim Audio',
    description: 'Cut a part of a song or recording on its waveform, with optional fade in and out.',
    category: 'media',
    keywords: ['trim', 'cut', 'audio', 'mp3', 'wav', 'm4a', 'ringtone', 'clip', 'fade', 'waveform', 'song', 'shorten'],
    inputs: {
      extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'webm'],
      mimeTypes: ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/ogg', 'audio/opus', 'audio/webm'],
      multiple: false,
      maxFiles: 1,
    },
    outputs: [
      { value: 'same', label: 'Same as input' },
      { value: 'mp3', label: 'MP3' },
      { value: 'wav', label: 'WAV' },
      { value: 'm4a', label: 'M4A' },
    ],
    options: [],
    engine: { kind: 'browser', id: 'media-trim' },
    limits: { maxFileSizeMB: 500, maxFiles: 1 },
    customPage: true,
  },
];

/** Browser engine ids these tools use (engines/groups/media.ts loads them). */
export const ENGINE_IDS: string[] = ['media-trim', 'media-compress'];
