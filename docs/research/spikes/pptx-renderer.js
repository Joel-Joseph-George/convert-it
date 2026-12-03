import { PptxViewer } from '@aiden0z/pptx-renderer';
import { renderAsync } from 'docx-preview';
window.pptx = async (url) => { const c = document.getElementById('c'); c.innerHTML = ''; c.style.width = '960px';
  const t0 = performance.now(); const v = await PptxViewer.open(await (await fetch(url)).arrayBuffer(), c, { renderMode: 'list', width: 960 });
  await new Promise(r => setTimeout(r, 800)); return { ms: Math.round(performance.now() - t0), slides: v.slideCount ?? null }; };
window.docx = async (url) => { const c = document.getElementById('c'); c.innerHTML = ''; c.style.width = 'auto';
  await renderAsync(await (await fetch(url)).arrayBuffer(), c, undefined, { breakPages: true }); return {}; };
