import { useEffect, useRef, useState } from 'preact/hooks';
import { getAttachment } from '../github/api';
import type { RepoEntry } from '../files/file-list';
import { FileLocation } from './folder-path';
import { HomeButton } from './home-button';
import type { SavedSettings } from '../session/settings';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

interface Props {
  settings: SavedSettings;
  files: RepoEntry[];
  path: string;
  page?: number;
  onBack(): void;
}

export function PdfScreen({ settings, files, path, page: initialPage, onBack }: Props) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const title = path.slice(path.lastIndexOf('/') + 1);

  useEffect(() => {
    let active = true;
    let loaded: PDFDocumentProxy | undefined;
    const file = files.find(item => item.type === 'blob' && item.path === path);
    if (!file) { setError(true); return; }
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();
        const blob = await getAttachment(settings.repo, file.sha, settings.token, 'application/pdf');
        // Use the platform's Helvetica-compatible system font rather than fetching pdf.js standard font data.
        const task = pdfjs.getDocument({
          data: await blob.arrayBuffer(),
          useSystemFonts: true,
          disableFontFace: false,
        });
        loaded = await task.promise;
        if (active) setDocument(loaded);
        else await loaded.destroy();
      } catch {
        if (active) setError(true);
      }
    })();
    return () => { active = false; if (loaded) void loaded.destroy(); };
  }, [settings, files, path]);

  useEffect(() => {
    if (!document || !initialPage) return;
    requestAnimationFrame(() => window.document.querySelector(`[aria-label=\"PDF page ${initialPage}\"]`)?.scrollIntoView({ block: 'start' }));
  }, [document, initialPage]);
  if (error) return <main class="panel note-panel"><header class="screen-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><HomeButton /><h1>{title}</h1></header><FileLocation path={path} /><p role="alert" class="error">Could not open PDF: {title}</p></main>;
  if (!document) return <main class="panel loading-panel"><p>Opening PDF…</p></main>;
  return <main class="panel pdf-panel">
    <header class="screen-header pdf-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><HomeButton /><h1>{title}</h1></header><FileLocation path={path} />
    <div class="pdf-controls"><button onClick={() => setZoom(value => Math.max(0.6, value - 0.2))} aria-label="Zoom out">−</button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom(value => Math.min(2.4, value + 0.2))} aria-label="Zoom in">+</button></div>
    <div class="pdf-pages">{Array.from({ length: document.numPages }, (_, index) => <PdfPage key={index + 1} document={document} pageNumber={index + 1} zoom={zoom} initiallyVisible={initialPage === index + 1} />)}</div>
  </main>;
}

function PdfPage({ document, pageNumber, zoom, initiallyVisible }: { document: PDFDocumentProxy; pageNumber: number; zoom: number; initiallyVisible: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [inRange, setInRange] = useState(initiallyVisible);
  const renderTask = useRef<RenderTask | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const observer = new IntersectionObserver(entries => setInRange(entries.some(entry => entry.isIntersecting)), { rootMargin: '1200px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const surface = canvas.current;
    const target = container.current;
    if (!surface || !target) return;
    const id = ++generation.current;
    let cancelled = false;
    renderTask.current?.cancel();
    renderTask.current = null;
    if (!inRange) {
      surface.width = 0;
      surface.height = 0;
      return;
    }
    void document.getPage(pageNumber).then(page => {
      if (cancelled || id !== generation.current) return;
      const base = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(1, target.parentElement?.clientWidth ?? target.clientWidth);
      const cssScale = availableWidth / base.width * zoom;
      const viewport = page.getViewport({ scale: cssScale });
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      target.style.width = `${viewport.width}px`;
      target.style.height = `${viewport.height}px`;
      surface.style.width = `${viewport.width}px`;
      surface.style.height = `${viewport.height}px`;
      surface.width = Math.ceil(viewport.width * ratio);
      surface.height = Math.ceil(viewport.height * ratio);
      const context = surface.getContext('2d');
      if (!context) return;
      const renderViewport = page.getViewport({ scale: cssScale * ratio });
      const task = page.render({ canvasContext: context, viewport: renderViewport });
      renderTask.current = task;
      void task.promise.catch(error => {
        if (error?.name !== 'RenderingCancelledException') console.error('PDF page render failed', error);
      });
    }).catch(() => {});
    return () => {
      cancelled = true;
      generation.current++;
      renderTask.current?.cancel();
      renderTask.current = null;
    };
  }, [document, pageNumber, zoom, inRange]);
  return <div class="pdf-page" ref={container} aria-label={`PDF page ${pageNumber}`}><canvas ref={canvas} /></div>;
}
