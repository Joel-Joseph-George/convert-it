/// <reference lib="webworker" />
import { findReplace, type FindOptions } from './findReplaceCore';

/**
 * Runs find & replace off the main thread. A regular expression with
 * catastrophic backtracking, such as (a+)+$, can run for minutes; here it can
 * only stall this worker, which the page terminates after a time limit.
 */
self.onmessage = (event: MessageEvent<{ id: number; text: string; options: FindOptions }>) => {
  const { id, text, options } = event.data;
  try {
    self.postMessage({ id, ok: true, value: findReplace(text, options) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
