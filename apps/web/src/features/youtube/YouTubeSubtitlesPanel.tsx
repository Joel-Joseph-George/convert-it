import * as React from 'react';
import { Captions, Download, ListOrdered, Loader2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/button';
import { Chip, Panel, inputClass } from '@/tools/media-trim/shared';
import type { CaptionFormat } from '@/features/captions/format';
import { TRACK_GROUP_LABELS, downloadText, type TrackGroup, type TrackOption } from './subtitles';
import { subtitlesErrorView, useSubtitlesStore, type CaptionFile } from './subtitlesStore';
import { useYouTubeStore } from './youtubeStore';

const FORMATS: { value: CaptionFormat; label: string }[] = [
  { value: 'srt', label: 'SRT' },
  { value: 'vtt', label: 'VTT' },
  { value: 'txt', label: 'TXT' },
];

const GROUPS: TrackGroup[] = ['uploaded', 'original', 'translated'];

function save(file: CaptionFile | null): void {
  if (file) downloadText(file.text, file.filename, file.mime);
}

/** "Subtitles & chapters": loads the caption list on request, then saves SRT/VTT/TXT files. */
export function YouTubeSubtitlesPanel(): React.ReactElement | null {
  const id = React.useId();
  const { info, url } = useYouTubeStore(useShallow((s) => ({ info: s.info, url: s.url })));
  const subs = useSubtitlesStore();

  if (!info) return null;
  const loaded = subs.videoKey === info.id;
  const status = loaded ? subs.status : 'idle';

  const load = (): void => {
    void subs.loadCaptions(url, info.id);
  };

  let body: React.ReactNode;
  if (status === 'idle') {
    body = (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Save the video&apos;s subtitles, auto-captions or chapter list as SRT, VTT or text files.
        </p>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={load}>
          <Captions className="h-3.5 w-3.5" />
          Find subtitles
        </Button>
      </div>
    );
  } else if (status === 'loading') {
    body = (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
        Looking for subtitles…
      </p>
    );
  } else if (status === 'error' && subs.error) {
    const view = subtitlesErrorView(subs.error);
    body = (
      <div className="space-y-3">
        <div role="alert" className="space-y-0.5 text-xs">
          <p className="font-medium text-foreground">{view.title}</p>
          <p className="text-muted-foreground">{view.message}</p>
        </div>
        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={load}>
          Try again
        </Button>
      </div>
    );
  } else {
    body = <ReadyBody id={id} />;
  }

  return (
    <div data-testid="youtube-subtitles">
      <Panel title="Subtitles & chapters">{body}</Panel>
    </div>
  );
}

function ReadyBody({ id }: { id: string }): React.ReactElement {
  const subs = useSubtitlesStore();
  const captions = subs.captions;
  const tracks = subs.options;
  const chapters = captions?.chapters ?? [];
  const selectId = `${id}-lang`;
  const formatLabelId = `${id}-format`;

  const grouped = GROUPS.map((group) => ({
    group,
    items: tracks.filter((t: TrackOption) => t.group === group),
  })).filter((g) => g.items.length > 0);

  const downloadSubtitles = async (): Promise<void> => {
    save(await subs.buildSubtitleFile());
  };

  const downloadError = subs.error ? subtitlesErrorView(subs.error) : null;

  return (
    <div className="space-y-4">
      {tracks.length > 0 ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor={selectId} className="block text-xs text-muted-foreground">
              Language
            </label>
            <select
              id={selectId}
              value={subs.selectedKey ?? ''}
              onChange={(e) => subs.selectTrack(e.target.value)}
              className={`${inputClass} font-sans`}
            >
              {grouped.map(({ group, items }) => (
                <optgroup key={group} label={TRACK_GROUP_LABELS[group]}>
                  {items.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <p id={formatLabelId} className="text-xs text-muted-foreground">
              Format
            </p>
            <div role="group" aria-labelledby={formatLabelId} className="flex gap-1.5">
              {FORMATS.map((f) => (
                <Chip
                  key={f.value}
                  selected={subs.format === f.value}
                  onClick={() => subs.setFormat(f.value)}
                >
                  <span className="px-1.5">{f.label}</span>
                </Chip>
              ))}
            </div>
          </div>

          <Button
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => void downloadSubtitles()}
            disabled={subs.downloading || !subs.selectedKey}
          >
            {subs.downloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {subs.downloading ? 'Preparing subtitles…' : 'Download subtitles'}
          </Button>

          {downloadError && (
            <div role="alert" className="space-y-0.5 text-xs">
              <p className="font-medium text-foreground">{downloadError.title}</p>
              <p className="text-muted-foreground">{downloadError.message}</p>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          This video has no subtitles or auto-captions.
        </p>
      )}

      <div className="space-y-2 border-t border-border pt-3">
        {chapters.length > 0 ? (
          <>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ListOrdered className="h-3.5 w-3.5" />
              {chapters.length === 1 ? '1 chapter' : `${chapters.length} chapters`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => save(subs.buildChaptersFile('txt'))}
              >
                <Download className="h-3.5 w-3.5" />
                Download chapters (TXT)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => save(subs.buildChaptersFile('srt'))}
              >
                <Download className="h-3.5 w-3.5" />
                Download chapters (SRT)
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">This video has no chapters.</p>
        )}
      </div>
    </div>
  );
}
