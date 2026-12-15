import { ConvertContext, ConvertResult, EngineError } from '../types';
import { toResult } from './common';
import { baseName, extensionOf } from './mediaMath';
import { languageCode, MAX_CUES, parseSubtitles, toSrt } from './subtitles';

/**
 * Add Subtitles: put an SRT or VTT file into a video as a subtitle track the
 * viewer can turn on and off (soft subtitles). The picture and sound are
 * copied, not re-encoded. MP4 gets a mov_text track (QuickTime, iPhone, VLC,
 * Windows), MKV an SRT track. The subtitles are re-written as clean SRT first,
 * so ffmpeg never parses the user's file as it is.
 */

export type SubtitleContainer = 'mp4' | 'mkv';
const MIME: Record<SubtitleContainer, string> = { mp4: 'video/mp4', mkv: 'video/x-matroska' };
export const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt']);

export interface AddSubtitlesOptions {
  format: SubtitleContainer;
  /** ISO 639-2 code, e.g. "eng". */
  language: string;
  /** Show the subtitles when the video starts. */
  showByDefault: boolean;
}

/** Sort the chosen files into one video and one subtitle file. */
export function pickFiles(files: File[]): { video: File; subtitles: File } {
  const subs = files.filter((f) => SUBTITLE_EXTENSIONS.has(extensionOf(f.name)));
  const videos = files.filter((f) => !SUBTITLE_EXTENSIONS.has(extensionOf(f.name)));
  const [video] = videos;
  const [subtitles] = subs;
  if (!video || !subtitles || videos.length > 1 || subs.length > 1) {
    throw new EngineError('INVALID_OPTIONS', 'Add one video and one .srt or .vtt subtitle file.');
  }
  return { video, subtitles };
}

export function subtitleArgs(video: string, subs: string, out: string, opts: AddSubtitlesOptions): string[] {
  return [
    '-i', video,
    '-i', subs,
    '-map', '0:v:0',
    '-map', '0:a?',
    '-map', '1:0',
    '-c', 'copy',
    '-c:s', opts.format === 'mp4' ? 'mov_text' : 'srt',
    '-metadata:s:s:0', `language=${languageCode(opts.language)}`,
    '-disposition:s:0', opts.showByDefault ? 'default' : '0',
    ...(opts.format === 'mp4' ? ['-movflags', '+faststart'] : []),
    out,
  ];
}

export async function addSubtitles(files: File[], opts: AddSubtitlesOptions, ctx: ConvertContext): Promise<ConvertResult> {
  const { video, subtitles } = pickFiles(files);
  if (subtitles.size > 5 * 1024 * 1024) throw new EngineError('FILE_TOO_LARGE', 'Subtitle files over 5 MB are not supported.');
  let cues;
  try {
    cues = parseSubtitles(await subtitles.text());
  } catch {
    throw new EngineError('FILE_CORRUPT', `"${subtitles.name}" has more than ${MAX_CUES.toLocaleString()} subtitles.`);
  }
  if (!cues.length) throw new EngineError('FILE_CORRUPT', `No subtitles found in "${subtitles.name}". Each needs a timing line such as 00:00:01,000 --> 00:00:03,500.`);
  const format: SubtitleContainer = opts.format === 'mkv' ? 'mkv' : 'mp4';
  const { runFfmpegOnFiles } = await import('../ffmpegEngine');
  const data = await runFfmpegOnFiles(
    [
      { name: video.name, data: video },
      { name: 'subtitles.srt', data: toSrt(cues) },
    ],
    format,
    ([v = '', s = ''], out) => subtitleArgs(v, s, out, { ...opts, format }),
    ctx,
  ).catch((err: unknown) => {
    if (err instanceof EngineError && err.code !== 'CONVERSION_FAILED') throw err;
    throw new EngineError(
      'CONVERSION_FAILED',
      format === 'mp4'
        ? `Could not put "${video.name}" into an MP4 with subtitles. Try MKV, which takes any video.`
        : `Could not add subtitles to "${video.name}".`,
    );
  });
  ctx.onProgress(100);
  return toResult(data, `${baseName(video.name)}-subtitled.${format}`, MIME[format]);
}
