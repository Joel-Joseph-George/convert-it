import * as React from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { ToolScreen } from '@/components/tool/ToolScreen';
import { useQueueStore } from '@/features/queue/queueStore';
import { findPair, pairIntro, pairTitle } from '@/features/seo/formatPairs';
import { pairPageTitle, SITE_NAME } from '@/features/seo/toolPages';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { recordToolVisit } from '@/features/home/recentTools';

export const Route = createFileRoute('/convert/$pair')({
  component: FormatPage,
});

/** A "PNG to WebP" page: the tool that does it, opened with that output chosen. */
function FormatPage(): React.ReactElement {
  const { pair: slug } = Route.useParams();
  const pair = findPair(slug);
  useDocumentTitle(pair ? pairPageTitle(pair) : `Page not found | ${SITE_NAME}`);
  React.useEffect(() => {
    if (!pair) return;
    useQueueStore.getState().setTargetFormat(pair.toolId, pair.target);
    recordToolVisit(pair.toolId);
  }, [pair]);
  if (!pair) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-xl font-semibold">Page not found</h1>
      </div>
    );
  }
  return <ToolScreen key={pair.slug} toolId={pair.toolId} heading={{ title: pairTitle(pair), intro: pairIntro(pair) }} />;
}
