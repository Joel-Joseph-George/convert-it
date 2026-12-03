import type { LaidOutPage } from './pagesToPdf';
import { waitForImages } from './pagesToPdf';

export interface LaidOutDeck {
  pages: LaidOutPage[];
  dispose: () => void;
}

/** Charts are drawn by echarts with a short entry animation; let it finish. */
const CHART_SETTLE_MS = 900;

export async function layoutPptx(data: ArrayBuffer, host: HTMLElement): Promise<LaidOutDeck> {
  const { PptxViewer } = await import('@aiden0z/pptx-renderer');
  const stage = document.createElement('div');
  host.append(stage);
  const viewer = await PptxViewer.open(data, stage, {
    renderMode: 'slide',
    fitMode: 'none',
    // Nothing leaves the device: no linked media, no pdf.js from a CDN.
    externalMedia: 'block',
    pdfjs: false,
  });
  const width = Math.round(viewer.slideWidth);
  const height = Math.round(viewer.slideHeight);
  stage.remove();

  const handles: { dispose: () => void }[] = [];
  const pages: LaidOutPage[] = [];
  for (let i = 0; i < viewer.slideCount; i++) {
    const page = document.createElement('div');
    page.style.cssText = `position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#fff;`;
    host.append(page);
    const handle = viewer.renderSlideToContainer(i, page, 1);
    if (!handle) continue;
    handles.push(handle);
    await handle.ready;
    pages.push({ element: page });
  }
  await waitForImages(host);
  await document.fonts.ready;
  if (host.querySelector('canvas, [_echarts_instance_]')) {
    await new Promise((resolve) => setTimeout(resolve, CHART_SETTLE_MS));
  }

  return {
    pages,
    dispose: () => {
      for (const handle of handles) handle.dispose();
      viewer.destroy();
    },
  };
}
