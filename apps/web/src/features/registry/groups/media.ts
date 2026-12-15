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

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'webm'];
const AUDIO_MIMES = ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/ogg', 'audio/opus', 'audio/webm'];

/** Video or audio files (Change Speed, Volume, Transcribe). */
const MEDIA_INPUT = {
  extensions: [...new Set([...VIDEO_INPUT.extensions, ...AUDIO_EXTENSIONS])],
  mimeTypes: [...new Set([...VIDEO_INPUT.mimeTypes, ...AUDIO_MIMES])],
  multiple: false,
  maxFiles: 1,
};

const SAME = [{ value: 'same', label: 'Same as input' }];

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
  {
    id: 'crop-rotate-video',
    name: 'Crop & Rotate Video',
    description: 'Crop a video by dragging on the preview, rotate or flip it, and make it smaller. Presets for 16:9, 9:16 and 1:1.',
    category: 'media',
    keywords: ['crop', 'rotate', 'flip', 'mirror', 'resize', 'video', 'aspect ratio', '16:9', '9:16', '1:1', 'square', 'vertical', 'portrait', 'reels', 'tiktok', 'shorts', 'scale'],
    inputs: VIDEO_INPUT,
    outputs: SAME,
    options: [],
    engine: { kind: 'browser', id: 'media-edit' },
    limits: { maxFileSizeMB: 2000, maxFiles: 1 },
    customPage: true,
  },
  {
    id: 'remove-audio',
    name: 'Remove Audio from Video',
    description: 'Mute a video by dropping its sound track. The picture is copied as it is, so nothing is re-encoded.',
    category: 'media',
    keywords: ['remove audio', 'mute', 'silent', 'strip sound', 'no sound', 'video', 'delete audio', 'mp4', 'webm'],
    inputs: { ...VIDEO_INPUT, multiple: true, maxFiles: 10 },
    outputs: SAME,
    options: [],
    engine: { kind: 'browser', id: 'media-edit' },
    limits: { maxFileSizeMB: 2000, maxFiles: 10 },
  },
  {
    id: 'change-speed',
    name: 'Change Speed',
    description: 'Speed up or slow down a video or a recording, from 0.25× to 4×, keeping the voice at its normal pitch.',
    category: 'media',
    keywords: ['speed', 'speed up', 'slow down', 'slow motion', 'fast forward', 'timelapse', 'playback rate', 'tempo', 'video', 'audio', 'podcast', '2x', '0.5x'],
    inputs: MEDIA_INPUT,
    outputs: SAME,
    options: [
      {
        id: 'speed',
        label: 'Speed',
        type: 'select',
        default: '1.5',
        choices: [
          { value: '0.25', label: '0.25× (4 times slower)' },
          { value: '0.5', label: '0.5×' },
          { value: '0.75', label: '0.75×' },
          { value: '1.25', label: '1.25×' },
          { value: '1.5', label: '1.5×' },
          { value: '2', label: '2×' },
          { value: '3', label: '3×' },
          { value: '4', label: '4× (4 times faster)' },
        ],
      },
      { id: 'keepPitch', label: 'Keep the pitch of voices and music', type: 'toggle', default: true },
    ],
    engine: { kind: 'browser', id: 'media-edit' },
    limits: { maxFileSizeMB: 1000, maxFiles: 1 },
  },
  {
    id: 'audio-volume',
    name: 'Volume & Normalise',
    description: 'Make audio louder or quieter in dB, or even out its loudness to a target (LUFS) without clipping. Works on video sound too.',
    category: 'media',
    keywords: ['volume', 'louder', 'quieter', 'boost', 'gain', 'normalize', 'normalise', 'loudness', 'lufs', 'db', 'amplify', 'audio', 'podcast', 'quiet video'],
    inputs: MEDIA_INPUT,
    outputs: SAME,
    options: [
      {
        id: 'mode',
        label: 'Adjust',
        type: 'select',
        default: 'normalise',
        choices: [
          { value: 'normalise', label: 'Normalise loudness' },
          { value: 'gain', label: 'Change volume by dB' },
        ],
      },
      {
        id: 'targetLufs',
        label: 'Loudness target',
        type: 'select',
        default: '-16',
        choices: [
          { value: '-14', label: '-14 LUFS (music streaming)' },
          { value: '-16', label: '-16 LUFS (podcasts, voice)' },
          { value: '-23', label: '-23 LUFS (broadcast, EBU R128)' },
        ],
        showWhen: { optionId: 'mode', equals: 'normalise' },
      },
      { id: 'gainDb', label: 'Gain (dB)', type: 'slider', default: 6, min: -20, max: 20, step: 1, showWhen: { optionId: 'mode', equals: 'gain' } },
    ],
    engine: { kind: 'browser', id: 'media-edit' },
    limits: { maxFileSizeMB: 1000, maxFiles: 1 },
  },
  {
    id: 'merge-audio',
    name: 'Merge Audio',
    description: 'Join several audio files into one, in the order you choose, with an optional crossfade.',
    category: 'media',
    keywords: ['merge', 'join', 'combine', 'concatenate', 'audio', 'mp3', 'songs', 'crossfade', 'mix', 'playlist', 'append'],
    inputs: { extensions: AUDIO_EXTENSIONS, mimeTypes: AUDIO_MIMES, multiple: true, maxFiles: 50 },
    outputs: [
      { value: 'mp3', label: 'MP3' },
      { value: 'wav', label: 'WAV' },
      { value: 'm4a', label: 'M4A' },
      { value: 'ogg', label: 'OGG (Opus)' },
    ],
    options: [],
    engine: { kind: 'browser', id: 'media-merge' },
    limits: { maxFileSizeMB: 500, maxFiles: 50 },
    customPage: true,
  },
  {
    id: 'video-frames',
    name: 'Frame Extractor',
    description: 'Save a frame from a video as an image, one every few seconds as a ZIP, or a contact sheet of thumbnails.',
    category: 'media',
    alsoIn: ['image'],
    keywords: ['frame', 'screenshot', 'still', 'thumbnail', 'contact sheet', 'grid', 'extract frames', 'video to images', 'png', 'jpg', 'snapshot', 'storyboard'],
    inputs: VIDEO_INPUT,
    outputs: [
      { value: 'png', label: 'PNG' },
      { value: 'jpg', label: 'JPG' },
    ],
    options: [],
    engine: { kind: 'browser', id: 'media-frames' },
    limits: { maxFileSizeMB: 2000, maxFiles: 1 },
    customPage: true,
  },
  {
    id: 'screen-recorder',
    name: 'Screen Recorder',
    description: 'Record your screen, a window or a tab, with your microphone and system sound if you like. Trim it and save as WebM or MP4.',
    category: 'media',
    keywords: ['screen recorder', 'record screen', 'screencast', 'capture', 'record tab', 'record window', 'microphone', 'tutorial', 'demo', 'webm', 'mp4'],
    // A recording made earlier can be opened here to trim and convert it.
    inputs: { extensions: ['webm', 'mp4'], mimeTypes: ['video/webm', 'video/mp4'], multiple: false, maxFiles: 1 },
    outputs: [
      { value: 'webm', label: 'WebM' },
      { value: 'mp4', label: 'MP4' },
    ],
    options: [],
    engine: { kind: 'browser', id: 'screen-recorder' },
    limits: { maxFileSizeMB: 2000, maxFiles: 1 },
    customPage: true,
  },
  {
    id: 'transcribe',
    name: 'Transcribe Audio & Video',
    description: 'Turn speech into text with a Whisper model that runs on your device. Export TXT, SRT or VTT subtitles.',
    category: 'media',
    alsoIn: ['text'],
    keywords: ['transcribe', 'transcription', 'speech to text', 'subtitles', 'captions', 'srt', 'vtt', 'whisper', 'dictation', 'interview', 'meeting', 'podcast', 'voice', 'ai'],
    inputs: MEDIA_INPUT,
    outputs: [
      { value: 'txt', label: 'TXT' },
      { value: 'srt', label: 'SRT' },
      { value: 'vtt', label: 'VTT' },
    ],
    options: [],
    engine: { kind: 'browser', id: 'whisper-transcribe' },
    limits: { maxFileSizeMB: 1000, maxFiles: 1 },
    customPage: true,
  },
];

/** Browser engine ids these tools use (engines/groups/media.ts loads them). */
export const ENGINE_IDS: string[] = ['media-trim', 'media-compress', 'media-edit', 'media-merge', 'media-frames', 'screen-recorder', 'whisper-transcribe'];
