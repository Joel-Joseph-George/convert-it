import * as React from 'react';

/**
 * Playback of a media element limited to the selection: tracks the current
 * time (smoothly while playing), plays from the start and stops at the end.
 */
export function useSelectionPlayer(
  el: HTMLMediaElement | null,
  start: number,
  end: number
): {
  current: number;
  playing: boolean;
  seek: (time: number) => void;
  toggleSelection: () => void;
  pause: () => void;
} {
  const [current, setCurrent] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const stopAt = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!el) return;
    let frame = 0;
    const tick = (): void => {
      setCurrent(el.currentTime);
      if (stopAt.current !== null && el.currentTime >= stopAt.current) {
        el.pause();
        el.currentTime = stopAt.current;
        stopAt.current = null;
      }
      if (!el.paused) frame = requestAnimationFrame(tick);
    };
    const onPlay = (): void => {
      setPlaying(true);
      frame = requestAnimationFrame(tick);
    };
    const onPause = (): void => {
      setPlaying(false);
      cancelAnimationFrame(frame);
      setCurrent(el.currentTime);
    };
    const onTime = (): void => setCurrent(el.currentTime);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onPause);
    el.addEventListener('seeked', onTime);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onPause);
      el.removeEventListener('seeked', onTime);
    };
  }, [el]);

  const seek = React.useCallback(
    (time: number) => {
      if (!el) return;
      el.currentTime = time;
      setCurrent(time);
    },
    [el]
  );

  const pause = React.useCallback(() => {
    stopAt.current = null;
    el?.pause();
  }, [el]);

  const toggleSelection = React.useCallback(() => {
    if (!el) return;
    if (!el.paused) {
      pause();
      return;
    }
    // Resume inside the selection, or start again from its beginning.
    if (el.currentTime < start || el.currentTime >= end - 0.05) el.currentTime = start;
    stopAt.current = end;
    void el.play().catch(() => setPlaying(false));
  }, [el, end, pause, start]);

  return { current, playing, seek, toggleSelection, pause };
}
