import { parseSubtitles, shiftCues, toSrt, toVtt } from '@/features/engines/media/subtitles';
import { baseName, type InstantTool } from './types';

/** SRT ⇄ VTT: read either format, optionally shift the timing, write the chosen one. */
export const subtitleConverter: InstantTool = {
  run(input, options) {
    if (!input.text.trim()) return [];
    let cues;
    try {
      cues = parseSubtitles(input.text);
    } catch (err) {
      return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
    }
    if (!cues.length) {
      return [{ kind: 'message', tone: 'error', text: 'No subtitles found. Each one needs a timing line such as 00:00:01,000 --> 00:00:03,500.' }];
    }
    const shift = Math.round(Number(options.shift ?? 0) * 1000);
    if (Number.isFinite(shift) && shift !== 0) cues = shiftCues(cues, shift);
    const to = options.to === 'srt' ? 'srt' : 'vtt';
    const text = to === 'srt' ? toSrt(cues) : toVtt(cues);
    return [
      { kind: 'message', tone: 'ok', text: `${cues.length.toLocaleString()} ${cues.length === 1 ? 'subtitle' : 'subtitles'}${shift ? `, moved ${shift > 0 ? 'later' : 'earlier'} by ${Math.abs(shift) / 1000} s` : ''}.` },
      {
        kind: 'text',
        label: to === 'srt' ? 'SRT' : 'WebVTT',
        text,
        filename: `${baseName(input, 'subtitles')}.${to}`,
        mime: to === 'srt' ? 'application/x-subrip' : 'text/vtt',
      },
    ];
  },
};
