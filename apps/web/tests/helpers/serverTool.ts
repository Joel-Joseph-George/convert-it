import { getToolById } from '@/features/registry/tools';

/**
 * Every queue tool now runs in the browser, but the queue still supports
 * server engines. Tests of that path mark a tool as server-backed for the
 * duration of the test; call the returned function to put it back.
 */
export function pretendServerTool(toolId: string): () => void {
  const tool = getToolById(toolId);
  if (!tool) throw new Error(`unknown tool ${toolId}`);
  const original = tool.engine;
  tool.engine = { kind: 'server', id: 'test-server' };
  return () => {
    tool.engine = original;
  };
}
