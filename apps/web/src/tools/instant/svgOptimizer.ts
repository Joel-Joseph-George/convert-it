import { optimize, type Config } from 'svgo/browser';
import { formatBytes, type InstantOutput, type InstantTool } from './types';

/**
 * SVG optimizer: svgo's default preset (the browser build), with scripts and
 * event handlers removed unless asked not to. The preview is an <img>, which
 * never runs an SVG's scripts.
 */

export interface SvgOptimizeSettings {
  precision: number;
  multipass: boolean;
  removeScripts: boolean;
}

export function svgoConfig(settings: SvgOptimizeSettings): Config {
  const precision = Math.min(6, Math.max(0, Math.round(settings.precision)));
  return {
    multipass: settings.multipass,
    floatPrecision: precision,
    plugins: ['preset-default', ...(settings.removeScripts ? (['removeScripts'] as const) : [])],
  };
}

export interface SvgOptimizeResult {
  data: string;
  before: number;
  after: number;
}

const encoder = new TextEncoder();

/** Optimise SVG text. Throws with svgo's message when the file isn't valid SVG/XML. */
export function optimizeSvg(text: string, settings: SvgOptimizeSettings): SvgOptimizeResult {
  if (!/<svg[\s>]/i.test(text)) throw new Error('This file has no <svg> element.');
  const { data } = optimize(text, svgoConfig(settings));
  return { data, before: encoder.encode(text).length, after: encoder.encode(data).length };
}

/** The SVG as it looks, without scripts or event handlers, for a preview. */
export function previewOf(text: string): string {
  return optimize(text, { plugins: ['removeScripts'] }).data;
}

/** How much smaller, "42.5%"; negative ("−3.0%") when the file grew. */
export function savedPercent(before: number, after: number): string {
  if (before === 0) return '0%';
  const pct = ((before - after) / before) * 100;
  return `${pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(1)}%`;
}

export const svgOptimizer: InstantTool = {
  async run(input, options) {
    const settings: SvgOptimizeSettings = {
      precision: Number(options.precision ?? 3),
      multipass: options.multipass !== false,
      removeScripts: options.removeScripts !== false,
    };
    const out: InstantOutput[] = [];
    for (const file of input.files ?? []) {
      let result: SvgOptimizeResult;
      const original = await file.text();
      try {
        result = optimizeSvg(original, settings);
      } catch (err) {
        const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
        out.push({ kind: 'message', tone: 'error', text: `${file.name} couldn't be optimised: ${reason}` });
        continue;
      }
      const blob = new Blob([result.data], { type: 'image/svg+xml' });
      const stem = file.name.replace(/\.[^.]+$/, '') || 'image';
      out.push({
        kind: 'stats',
        items: [
          { label: 'Before', value: formatBytes(result.before) },
          { label: 'After', value: formatBytes(result.after) },
          { label: 'Saved', value: result.after <= result.before ? formatBytes(result.before - result.after) : '0 B' },
          { label: 'Reduction', value: savedPercent(result.before, result.after) },
        ],
      });
      // The preview of the original has its scripts taken out too: a blob: URL opened in a tab runs on this site.
      out.push({ kind: 'image', label: `Before: ${file.name}`, blob: new Blob([previewOf(original)], { type: 'image/svg+xml' }), filename: file.name, alt: `Preview of the original ${file.name}` });
      out.push({ kind: 'image', label: `After: ${stem}.min.svg`, blob, filename: `${stem}.min.svg`, alt: `Preview of the optimised ${file.name}` });
      out.push({ kind: 'text', label: `SVG code (${stem}.min.svg)`, text: result.data, filename: `${stem}.min.svg`, mime: 'image/svg+xml' });
    }
    return out;
  },
};
