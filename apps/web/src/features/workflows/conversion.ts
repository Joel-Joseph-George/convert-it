import { runConversion } from '../engines/registry';
import { EngineError, type ConvertContext } from '../engines/types';
import { getToolById, TOOLS } from '../registry/tools';
import type { ToolDefinition } from '../registry/types';
import { runServerConversion } from '../server/serverConversion';
import { resizeProblem } from '../engines/image/resize';

export type Options = Record<string, string | number | boolean>;
export interface Step {
  toolId: string;
  format: string;
  options: Options;
}

export function defaultStep(tool: ToolDefinition): Step {
  return {
    toolId: tool.id,
    format: tool.outputs[0]?.value ?? '',
    options: Object.fromEntries(
      tool.options.map((option) => [option.id, option.default])
    ),
  };
}

/** Tools with their own page instead of the convert queue, so they can't be chained. */
export const CUSTOM_PAGE_TOOLS = new Set([
  'chat-pdf',
  'image-editor',
  'youtube',
  'pdf-editor',
  'sign-pdf',
  ...TOOLS.filter((tool) => tool.customPage).map((tool) => tool.id),
]);

/** Tools that need a second kind of file next to the first (a video and its subtitles), which a chain can't give them. */
const NEEDS_SECOND_FILE = new Set(['add-subtitles']);

export function nextTools(previous: Step): ToolDefinition[] {
  const extensions =
    previous.format === 'same'
      ? (getToolById(previous.toolId)?.inputs.extensions ?? [])
      : [previous.format];
  return TOOLS.filter(
    (tool) =>
      !CUSTOM_PAGE_TOOLS.has(tool.id) &&
      !NEEDS_SECOND_FILE.has(tool.id) &&
      !tool.instant &&
      extensions.length > 0 &&
      extensions.every((ext) => tool.inputs.extensions.includes(ext))
  );
}

function extensionOf(file: File): string {
  return file.name.split('.').pop()?.toLowerCase() ?? '';
}

/** Is this file an old format the tool hands to the server? */
export function needsServerFallback(tool: ToolDefinition, file: File): boolean {
  return tool.serverFallback?.extensions.includes(extensionOf(file)) ?? false;
}

/** Will this batch of files be uploaded to the server for this tool? */
export function runsOnServer(tool: ToolDefinition, files: File[]): boolean {
  return tool.engine.kind === 'server' || files.some((file) => needsServerFallback(tool, file));
}

/** Why a step's options can't run yet (shown by the Convert button); null when they can. */
export function stepProblem(step: Step): string | null {
  if (step.toolId === 'image-resize') return resizeProblem(step.options);
  return null;
}

/** Image steps whose output has the same pixel size as their input. */
const SIZE_KEEPING_TOOLS = new Set([
  'heic-to-jpg', 'remove-metadata', 'image-watermark', 'redact-image', 'remove-solid-background', 'photo-filters', 'image-caption',
]);

/** True when a step hands on pictures the size it got them (so a later step can start from the queued file's size). */
export function keepsImageSize(step: Step): boolean {
  if (step.toolId === 'image-convert') return !(Number(step.options.resize) > 0);
  return SIZE_KEEPING_TOOLS.has(step.toolId);
}

/** Tools that turn all the queued files into one result. */
const COMBINING_TOOLS = new Set(['merge-pdf', 'images-to-pdf', 'stitch-images', 'gif-maker', 'add-subtitles']);

export function combinesFiles(step: Step): boolean {
  return COMBINING_TOOLS.has(step.toolId);
}

export interface Output {
  filename: string;
  blob: Blob;
  sizeBytes: number;
}

export async function runWorkflow(
  steps: Step[],
  inputs: File[],
  ctx: ConvertContext,
  limits: { serverMaxUploadMB?: number } = {}
): Promise<Output[]> {
  let files = inputs;
  let outputs: Output[] = [];
  for (const [index, step] of steps.entries()) {
    const tool = getToolById(step.toolId);
    if (!tool || !tool.outputs.some((output) => output.value === step.format)) {
      throw new EngineError(
        'TOOL_DISABLED',
        'This conversion is no longer available.'
      );
    }
    outputs = [];
    const batches = combinesFiles(step) ? [files] : files.map((file) => [file]);
    for (const [batchIndex, batch] of batches.entries()) {
      ctx.signal?.throwIfAborted();
      const input = batch[0];
      if (!input)
        throw new EngineError('CONVERSION_FAILED', 'Choose a file to convert.');
      const limit = tool.inputs.maxFiles ?? tool.limits.maxFiles;
      if (index > 0 && limit && batch.length > limit) {
        throw new EngineError(
          'TOO_MANY_FILES',
          `${tool.name} accepts up to ${limit} files per run.`
        );
      }
      if (index > 0) {
        for (const file of batch) {
          const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
          if (!tool.inputs.extensions.includes(extension)) {
            throw new EngineError(
              'UNSUPPORTED_FILE_TYPE',
              `${tool.name} cannot use the previous output "${file.name}".`
            );
          }
          const maxMB =
            runsOnServer(tool, [file]) && limits.serverMaxUploadMB
              ? Math.min(tool.limits.maxFileSizeMB, limits.serverMaxUploadMB)
              : tool.limits.maxFileSizeMB;
          if (file.size > maxMB * 1024 * 1024) {
            throw new EngineError(
              'FILE_TOO_LARGE',
              `The intermediate file exceeds the ${maxMB} MB limit for ${tool.name}.`
            );
          }
        }
      }
      const context = {
        signal: ctx.signal,
        onProgress: (percent: number) =>
          ctx.onProgress(
            Math.round(
              ((index + (batchIndex + percent / 100) / batches.length) * 100) /
                steps.length
            )
          ),
      };
      const results =
        runsOnServer(tool, batch)
          ? [
              await runServerConversion(
                tool.id,
                input,
                { ...step.options, format: step.format },
                context
              ),
            ]
          : await runConversion(
              tool,
              batch,
              step.options,
              step.format,
              context
            );
      if (!results.length)
        throw new EngineError(
          'CONVERSION_FAILED',
          `${tool.name} produced no file.`
        );
      outputs.push(...results);
    }
    if (index + 1 < steps.length) {
      files = outputs.map(
        (result) =>
          new File([result.blob], result.filename, { type: result.blob.type })
      );
    }
  }
  ctx.signal?.throwIfAborted();
  return outputs;
}
