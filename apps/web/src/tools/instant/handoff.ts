/** A file dropped on the home page (or shared to the app), waiting for an instant tool to open. */
let pending: { toolId: string; file: File } | null = null;

export function setInstantHandoff(toolId: string, file: File): void {
  pending = { toolId, file };
}

/** Read and clear, if the waiting file is for this tool. */
export function takeInstantHandoff(toolId: string): File | null {
  if (pending?.toolId !== toolId) return null;
  const { file } = pending;
  pending = null;
  return file;
}
