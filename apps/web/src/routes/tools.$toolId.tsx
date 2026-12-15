import * as React from 'react';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { getToolById, TOOL_REDIRECTS } from '@/features/registry/tools';
import { ToolScreen } from '@/components/tool/ToolScreen';
import { recordToolVisit } from '@/features/home/recentTools';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { SITE_NAME, toolTitle } from '@/features/seo/toolPages';

export const Route = createFileRoute('/tools/$toolId')({
  component: ToolPage,
});

function ToolPage(): React.ReactElement {
  const { toolId } = Route.useParams();
  const redirect = TOOL_REDIRECTS[toolId];
  const shown = getToolById(redirect ?? toolId);
  useDocumentTitle(shown ? toolTitle(shown) : `Tool not found | ${SITE_NAME}`);
  React.useEffect(() => {
    if (!redirect && getToolById(toolId)) recordToolVisit(toolId);
  }, [toolId, redirect]);
  if (redirect) {
    // Old links to tools that now live inside a combined tool.
    return <Navigate to="/tools/$toolId" params={{ toolId: redirect }} replace />;
  }
  return <ToolScreen toolId={toolId} />;
}
