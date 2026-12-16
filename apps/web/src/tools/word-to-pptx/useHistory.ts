import * as React from 'react';

const LIMIT = 100;
/** Keystrokes in the same field closer together than this are one undo step. */
const TYPING_PAUSE_MS = 800;

interface State<T> {
  past: T[];
  present: T | null;
  future: T[];
}

export interface History<T> {
  value: T | null;
  /** Records a change. Pass the same `typingKey` for keystrokes in one field to undo them together. */
  set(next: T, typingKey?: string): void;
  /** Starts over with this value and no history. */
  reset(value: T): void;
  clear(): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
}

/** Undo and redo for an immutable value. */
export function useHistory<T>(): History<T> {
  const [state, setState] = React.useState<State<T>>({ past: [], present: null, future: [] });
  const lastTyping = React.useRef<{ key: string; at: number } | null>(null);

  const set = React.useCallback((next: T, typingKey?: string) => {
    const now = Date.now();
    const last = lastTyping.current;
    const sameTyping = Boolean(typingKey && last && last.key === typingKey && now - last.at < TYPING_PAUSE_MS);
    lastTyping.current = typingKey ? { key: typingKey, at: now } : null;
    setState((s) => {
      if (s.present === null) return { past: [], present: next, future: [] };
      if (sameTyping) return { ...s, present: next, future: [] };
      return { past: [...s.past, s.present].slice(-LIMIT), present: next, future: [] };
    });
  }, []);

  const reset = React.useCallback((value: T) => {
    lastTyping.current = null;
    setState({ past: [], present: value, future: [] });
  }, []);

  const clear = React.useCallback(() => {
    lastTyping.current = null;
    setState({ past: [], present: null, future: [] });
  }, []);

  const undo = React.useCallback(() => {
    lastTyping.current = null;
    setState((s) => {
      const prev = s.past[s.past.length - 1];
      if (prev === undefined || s.present === null) return s;
      return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future] };
    });
  }, []);

  const redo = React.useCallback(() => {
    lastTyping.current = null;
    setState((s) => {
      const [next, ...rest] = s.future;
      if (next === undefined || s.present === null) return s;
      return { past: [...s.past, s.present], present: next, future: rest };
    });
  }, []);

  return {
    value: state.present,
    set,
    reset,
    clear,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
