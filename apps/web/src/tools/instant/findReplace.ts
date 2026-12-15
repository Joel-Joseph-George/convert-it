import { baseName, type InstantOutput, type InstantTool } from './types';
import { runFindReplace, SupersededError } from './findReplaceRunner';
import type { FindOptions } from './findReplaceCore';

export const findReplaceTool: InstantTool = {
  async run(input, options) {
    if (!input.text) return [];
    const o: FindOptions = {
      find: String(options.find ?? ''),
      replace: String(options.replace ?? ''),
      useRegex: options.useRegex === true,
      caseSensitive: options.caseSensitive === true,
      wholeWord: options.wholeWord === true,
    };
    if (!o.find) return [{ kind: 'message', tone: 'info', text: 'Type what to find in the Find box.' }];
    let found;
    try {
      found = await runFindReplace(input.text, o);
    } catch (err) {
      // A newer keystroke started another search; the page shows that one instead.
      if (err instanceof SupersededError) throw err;
      return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
    }
    if (found.count === 0) return [{ kind: 'message', tone: 'info', text: 'No matches.' }];
    const out: InstantOutput[] = [
      { kind: 'stats', items: [{ label: 'Matches', value: String(found.count) }] },
      { kind: 'diff', label: 'Preview', parts: found.preview },
      { kind: 'text', label: 'Result', text: found.result, filename: `${baseName(input, 'text')}-replaced.txt` },
    ];
    return out;
  },
};
