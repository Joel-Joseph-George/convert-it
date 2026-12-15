import * as React from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Play, Cpu, ShieldCheck } from 'lucide-react';
import { getToolById } from '@/features/registry/tools';
import { useQueueStore, type QueueItem } from '@/features/queue/queueStore';
import { EngineBadge } from '@/components/shared/EngineBadge';
import { FavoriteButton } from '@/components/tool/FavoriteButton';
import { RelatedTools } from '@/components/tool/RelatedTools';
import { GROUP_PAGES } from '@/tools/pages';
import { categoryLabel } from '@/features/registry/categories';
import { PrivacyLine } from '@/components/shared/PrivacyLine';
import { DropZone } from '@/components/tool/DropZone';
import { FormatPills } from '@/components/tool/FormatPills';
import { ToolOptions } from '@/components/tool/ToolOptions';
import { ChainEditor, ConversionLibrary } from '@/components/tool/ConversionWorkflow';
import { defaultStep, needsServerFallback, nextTools, stepProblem, type Step } from '@/features/workflows/conversion';
import { ServerFallbackNotice } from '@/components/tool/ServerFallbackNotice';
import { FileQueue } from '@/components/tool/FileQueue';
import { DataPreviewTable } from '@/components/tool/DataPreviewTable';
import { MetadataPreview } from '@/components/tool/MetadataPreview';
import { LivePreview } from '@/components/tool/LivePreview';
import { PREVIEWS } from '@/features/engines/groups/image';
import { Button } from '@/components/ui/button';
import { useServerHealth } from '@/features/server/useServerHealth';
import { ServerWakeBanner } from '@/features/server/ServerWakeBanner';
import { ErrorAlert } from '@/components/shared/ErrorAlert';

const EMPTY_ITEMS: QueueItem[] = [];
const EMPTY_OPTIONS: Record<string, string | number | boolean> = {};
const EMPTY_STEPS: Step[] = [];

const ChatPdfPage = React.lazy(() => import('@/tools/chat-pdf/ChatPdfPage'));
const ImageEditorPage = React.lazy(() => import('@/tools/image-editor/ImageEditorPage'));
const YouTubePage = React.lazy(() => import('@/tools/youtube/YouTubePage'));
const PdfEditorPage = React.lazy(() => import('@/tools/pdf-pages/PdfEditorPage'));
const SignPdfPage = React.lazy(() => import('@/tools/pdf-pages/SignPdfPage'));
const InstantToolPage = React.lazy(() => import('@/tools/instant/InstantToolPage'));

/** A page's own heading in place of the tool's (the format pages, e.g. "PNG to WebP"). */
export interface ScreenHeading {
  title: string;
  intro: string;
}

/** One tool's page with its related tools: what /tools/$toolId and the format pages show. */
export function ToolScreen({ toolId, heading }: { toolId: string; heading?: ScreenHeading }): React.ReactElement {
  const shown = getToolById(toolId);
  return (
    <div className="space-y-12">
      <ToolBody toolId={toolId} heading={heading} />
      {shown && <RelatedTools key={shown.id} tool={shown} />}
    </div>
  );
}

/** The page for one tool: a custom page, an instant tool, or the converter. */
function ToolBody({ toolId, heading }: { toolId: string; heading?: ScreenHeading }): React.ReactElement {
  if (heading && getToolById(toolId)?.customPage) {
    // Custom pages draw their own header: the format page's heading goes above it.
    return (
      <div className="space-y-4">
        <p className="rounded-btn border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{heading.title}: </span>
          {heading.intro}
        </p>
        <ToolBody toolId={toolId} />
      </div>
    );
  }
  if (toolId === 'chat-pdf') {
    return <React.Suspense fallback={<p role="status">Opening chat…</p>}><ChatPdfPage /></React.Suspense>;
  }
  if (toolId === 'image-editor') {
    return <React.Suspense fallback={<p role="status">Opening editor…</p>}><ImageEditorPage /></React.Suspense>;
  }
  if (toolId === 'pdf-editor') {
    return <React.Suspense fallback={<p role="status">Opening PDF editor…</p>}><PdfEditorPage /></React.Suspense>;
  }
  if (toolId === 'sign-pdf') {
    return <React.Suspense fallback={<p role="status">Opening PDF signer…</p>}><SignPdfPage /></React.Suspense>;
  }
  const instantTool = getToolById(toolId);
  const CustomPage = instantTool?.customPage ? GROUP_PAGES[toolId] : undefined;
  if (instantTool && CustomPage) {
    return (
      <React.Suspense fallback={<p role="status">Opening {instantTool.name}…</p>}>
        <CustomPage key={toolId} tool={instantTool} />
      </React.Suspense>
    );
  }
  if (instantTool?.instant) {
    return (
      <React.Suspense fallback={<p role="status">Opening {instantTool.name}…</p>}>
        <InstantToolPage key={toolId} tool={instantTool} />
      </React.Suspense>
    );
  }
  if (toolId === 'youtube') {
    return <React.Suspense fallback={<p role="status">Opening downloader…</p>}><YouTubePage /></React.Suspense>;
  }
  return <ConverterPage toolId={toolId} heading={heading} />;
}

function ConverterPage({ toolId, heading }: { toolId: string; heading?: ScreenHeading }): React.ReactElement {
  const tool = getToolById(toolId);
  const navigate = useNavigate();

  // Select only this tool's slice so progress on other tools doesn't re-render the page.
  const toolItems = useQueueStore((s) => s.items[toolId]) ?? EMPTY_ITEMS;
  const selectedFormat = useQueueStore((s) => s.selectedFormat[toolId]);
  const currentOptions = useQueueStore((s) => s.options[toolId]) ?? EMPTY_OPTIONS;
  const storageError = useQueueStore((s) => s.historyError[toolId]) ?? '';
  const tail = useQueueStore((s) => s.tails[toolId]) ?? EMPTY_STEPS;
  const addFiles = useQueueStore((s) => s.addFiles);
  const removeItem = useQueueStore((s) => s.removeItem);
  const clearQueue = useQueueStore((s) => s.clearQueue);
  const setTargetFormat = useQueueStore((s) => s.setTargetFormat);
  const setOption = useQueueStore((s) => s.setOption);
  const initOptions = useQueueStore((s) => s.initOptions);
  const startConversion = useQueueStore((s) => s.startConversion);
  const retryItem = useQueueStore((s) => s.retryItem);
  const setTail = useQueueStore((s) => s.setTail);
  const prepareReplay = useQueueStore((s) => s.prepareReplay);
  const setServerMaxUploadMB = useQueueStore((s) => s.setServerMaxUploadMB);
  const downloadAllZip = useQueueStore((s) => s.downloadAllZip);
  const zipProgress = useQueueStore((s) => s.zipProgress[toolId]);

  const { isWakingUp, serverError, limits, retry: retryHealth } = useServerHealth();
  React.useEffect(() => {
    setServerMaxUploadMB(limits?.maxUploadMB);
  }, [limits?.maxUploadMB, setServerMaxUploadMB]);

  const isServerTool = tool?.engine.kind === 'server';
  // Old formats (.doc, .ppt) in the queue go to the server even though the tool is a browser tool.
  const fallbackFiles = tool ? toolItems.filter((item) => needsServerFallback(tool, item.file)) : [];
  const usesFallback = fallbackFiles.some((item) => item.status !== 'done');
  // The whole run goes to the server (privacy line, footer)…
  const usesServer = isServerTool || tail.some(step => getToolById(step.toolId)?.engine.kind === 'server');
  // …or at least one file does (server wake-up and offline banners).
  const needsServer = usesServer || usesFallback;
  const serverRefuses = (id: string) => limits?.serverTools?.[id] === false;
  const isToolUnavailable =
    (isServerTool && serverRefuses(toolId)) ||
    tail.some(step => getToolById(step.toolId)?.engine.kind === 'server' && serverRefuses(step.toolId));
  const fallbackExtensions = [...new Set(fallbackFiles.map((item) => item.file.name.split('.').pop()?.toLowerCase() ?? ''))];

  const effectiveMaxFileSizeMB =
    (isServerTool && limits?.maxUploadMB
      ? limits.maxUploadMB
      : tool?.limits.maxFileSizeMB) ?? 25;
  const currentFormat = selectedFormat || tool?.outputs[0]?.value || '';

  React.useEffect(() => {
    if (tool && tool.options.length > 0) {
      const defaults: Record<string, string | number | boolean> = {};
      tool.options.forEach((opt) => {
        defaults[opt.id] = opt.default;
      });
      initOptions(tool.id, defaults);
    }
  }, [tool, initOptions]);

  if (!tool) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
        <div className="rounded-card border border-border bg-card p-8 max-w-md w-full">
          <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
            Tool Not Found
          </span>
          <h1 className="mt-2 text-xl font-semibold">Unknown Converter</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            No tool with id "{toolId}" exists in the converter registry.
          </p>
          <div className="mt-6">
            <Link to="/tools">
              <Button size="sm">Browse all tools</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleFilesAdded = (files: File[]): void => {
    addFiles(tool.id, files, currentFormat);
  };

  const handleConvert = (): void => {
    void startConversion(tool.id);
  };

  const first = { toolId, format: currentFormat, options: { ...defaultStep(tool).options, ...currentOptions } };
  const changeFormat = (format: string) => {
    setTargetFormat(tool.id, format);
    if (tail[0] && !nextTools({ ...first, format }).some(candidate => candidate.id === tail[0]?.toolId)) {
      setTail(tool.id, []);
    }
  };

  // Photo tools with a live preview draw the first queued photo.
  const loadPreview = PREVIEWS[tool.id];
  const previewFile = toolItems[0]?.file;

  const optionProblem = [first, ...tail].map(stepProblem).find((p) => p !== null) ?? null;
  const hasPendingItems = toolItems.some(
    (i) => i.status === 'ready' || i.status === 'failed'
  );
  const isConverting = toolItems.some((i) => i.status === 'converting');

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      {/* Breadcrumb & Navigation */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          to="/tools"
          search={{ q: '', category: tool.category }}
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Tools</span>
        </Link>
        <span>/</span>
        <span className="text-foreground font-medium">
          {categoryLabel(tool.category)}
        </span>
      </div>

      {/* Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl text-foreground">
            {heading?.title ?? tool.name}
          </h1>
          <div className="flex items-center gap-1">
            <FavoriteButton toolId={tool.id} toolName={tool.name} />
            <EngineBadge engine={tool.engine.kind} badge={tool.badge} serverFallback={tool.serverFallback?.extensions} />
          </div>
        </div>

        <p className="max-w-3xl text-sm text-muted-foreground">{heading?.intro ?? tool.description}</p>

        {tool.notes && (
          <div className="rounded-btn border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Note: </span>
            {tool.notes}
          </div>
        )}

        <PrivacyLine engine={usesServer ? 'server' : 'browser'} />
      </div>

      {/* Server wake up banner */}
      {needsServer && isWakingUp && <ServerWakeBanner />}

      {/* Server offline error */}
      {needsServer && serverError && (
        <ErrorAlert
          error={{
            code: 'SERVER_OFFLINE',
            message: 'The conversion server is currently offline or unreachable.',
          }}
          onAction={retryHealth}
        />
      )}

      {/* Server tool disabled error */}
      {isToolUnavailable && (
        <ErrorAlert
          error={{
            code: 'TOOL_DISABLED',
            message: 'This tool is unavailable on the server because the required system engine is not installed.',
          }}
          onAction={() => void navigate({ to: '/tools' })}
        />
      )}

      {/* Files on the left, settings on the right on wide screens; stacked otherwise. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="min-w-0 space-y-6">
          {/* DropZone */}
          <DropZone
            onFilesAdded={handleFilesAdded}
            acceptedExtensions={tool.inputs.extensions}
            maxFileSizeMB={effectiveMaxFileSizeMB}
            multiple={tool.inputs.multiple}
            compact={toolItems.length > 0}
            categoryName={tool.category}
          />

          {fallbackFiles.length > 0 && (
            <ServerFallbackNotice
              extensions={fallbackExtensions}
              localExtensions={tool.inputs.extensions.filter((ext) => !tool.serverFallback?.extensions.includes(ext))}
              unavailable={serverRefuses(tool.id)}
            />
          )}

          {/* Data Preview Table for Tabular Data Tools */}
          {tool.id === 'remove-metadata' && toolItems.length > 0 && (
            <MetadataPreview files={toolItems.map((item) => item.file)} />
          )}

          {previewFile && loadPreview && (
            <LivePreview file={previewFile} options={first.options} loadRender={loadPreview} count={toolItems.length} />
          )}

          {tool.category === 'data' && toolItems.length > 0 && (
            <DataPreviewTable file={toolItems[0]?.file} />
          )}

          {/* File Queue */}
          <FileQueue
            items={toolItems}
            onRemoveItem={(id) => removeItem(tool.id, id)}
            onClearQueue={() => clearQueue(tool.id)}
            onRetryItem={(id) => retryItem(tool.id, id)}
            onDownloadAllZip={() => void downloadAllZip(tool.id)}
            zipProgress={zipProgress}
            isServerItem={(item) => needsServerFallback(tool, item.file)}
          />

        </div>

        <aside aria-label="Conversion settings" className="min-w-0 space-y-6">
          {/* Target Format Selector */}
          <FormatPills
            outputs={tool.outputs}
            selectedFormat={currentFormat}
            onSelectFormat={changeFormat}
          />

          {/* Tool Options */}
          <ToolOptions
            tool={tool}
            values={currentOptions}
            onPatch={(patch) => {
              for (const [optId, val] of Object.entries(patch)) setOption(tool.id, optId, val);
            }}
            source={toolItems[0]?.file}
            count={toolItems.length}
          />

          <ChainEditor
            first={first}
            tail={tail}
            onChange={(steps) => setTail(tool.id, steps)}
            source={toolItems[0]?.file}
            count={toolItems.length}
          />
          <ConversionLibrary
            key={toolId}
            first={first} busy={isConverting} storageError={storageError}
            apply={preset => {
              changeFormat(preset.format);
              for (const [id, value] of Object.entries({ ...defaultStep(tool).options, ...preset.options })) {
                setOption(tool.id, id, value);
              }
            }}
            replay={async (steps, files) => {
              // Queue the run (with its chain and settings) on its own tool, show
              // that page, then convert there so progress and cancel are visible.
              const run = prepareReplay(steps, files);
              if (run.toolId !== toolId) {
                await navigate({ to: '/tools/$toolId', params: { toolId: run.toolId } });
              }
              await startConversion(run.toolId, { ids: run.ids, record: false });
            }}
          />

          {/* Main Convert Action Button */}
          {toolItems.length > 0 && (
            <div className="pt-2">
              <Button
                size="lg"
                onClick={handleConvert}
                disabled={!hasPendingItems || isConverting || isToolUnavailable || optionProblem !== null}
                aria-describedby={optionProblem ? 'convert-blocked' : undefined}
                className="w-full h-11 text-sm font-medium gap-2 shadow-none"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {isConverting
                    ? 'Processing queue...'
                    : hasPendingItems
                    ? 'Convert remaining files'
                    : 'All files converted'}
                </span>
              </Button>
              {optionProblem && hasPendingItems && (
                <p id="convert-blocked" className="mt-2 text-xs text-destructive">
                  {optionProblem}
                </p>
              )}
            </div>
          )}

        </aside>
      </div>

      {/* Footer Engine / Sandbox Status Strip */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-border pt-4 text-[11px] font-mono text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <Cpu className="h-3.5 w-3.5 text-primary stroke-[1.75]" />
          <span>
            {!usesServer
              ? 'WASM Sandbox Active • Client Memory'
              : 'Server Sandbox • Ephemeral Isolation'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span>{usesServer ? 'Server processing' : 'Local processing'}</span>
          <span>•</span>
          <span className="flex items-center gap-1 text-success">
            <ShieldCheck className="h-3.5 w-3.5" />
            {usesServer ? 'Ephemeral jobs' : 'On this device'}
          </span>
        </div>
      </div>
    </div>
  );
}
