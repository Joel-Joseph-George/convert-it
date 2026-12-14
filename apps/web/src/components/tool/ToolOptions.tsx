import type * as React from 'react';
import type { ToolDefinition } from '@/features/registry/types';
import { OptionsPanel } from './OptionsPanel';
import { ResizeOptions } from './ResizeOptions';

type Values = Record<string, string | number | boolean>;

/**
 * A tool's options on the converter page and in chained steps: the generic
 * panel, or a tool's own controls where it has them (Resize Image).
 */
export function ToolOptions({
  tool,
  values,
  onPatch,
  source,
  count,
  idPrefix,
}: {
  tool: ToolDefinition;
  values: Values;
  onPatch: (patch: Values) => void;
  /** The first queued file, for options that start from it (image size). */
  source?: File;
  count?: number;
  idPrefix?: string;
}): React.ReactElement | null {
  if (tool.options.length === 0) return null;
  if (tool.id === 'image-resize') {
    return <ResizeOptions values={values} onPatch={onPatch} source={source} count={count} idPrefix={idPrefix} />;
  }
  return <OptionsPanel options={tool.options} values={values} onChange={(id, value) => onPatch({ [id]: value })} idPrefix={idPrefix} />;
}
