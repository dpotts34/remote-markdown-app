import { useEffect, useRef, useState } from 'preact/hooks';
import { getAttachment } from '../github/api';
import type { NoteFile } from '../files/file-list';
import type { SavedSettings } from '../session/settings';
import type { PDFDocumentProxy } from 'pdfjs-dist';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  path: string;
  onBack(): void;
}

export function PdfScreen({ settings, files, path, onBack }: Props) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const title = path.slice(path.lastIndexOf('/') + 1);

  useEffect(() => {
    let active = true;
    let loaded: PDFDocumentProxy | undefined;
    const file = files.find(item => item.type === 'blob' && item.path === path);
    if (!file) { setError(true); return; }
    const [owner, repo] = settings.repo.split('/');
    void (async () => {
      try {
        // PDF.js is kept out of the startup bundle and loaded only for a PDF route.
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        const blob = await getAttachment(owner, repo, file.sha, settings.token, 'application/pdf');
        const task = pdfjs.getDocument({ data: await blob.arrayBuffer(), useSystemFonts: false, disableFontFace: true });
        loaded = await task.promise;
        if (active) setDocument(loaded);
        else await loaded.destroy();
      } catch {
        if (active) setError(true);
      }
    })();
    return () => { active = false; if (loaded) void loaded.destroy(); };
  }, [settings, files, path]);

  if (error) return <main class="panel note-panel"><header class="screen-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><h1>{title}</h1></header><p role="alert" class="error">Could not open PDF: {title}</p></main>;
  if (!document) return <main class="panel loading-panel"><p>Opening PDF…</p></main>;
  return <main class="panel pdf-panel">
    <header class="screen-header pdf-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><h1>{title}</h1></header>
    <div class="pdf-controls"><button onClick={() => setZoom(value => Math.max(0.6, value - 0.2))} aria-label="Zoom out">−</button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom(value => Math.min(2.4, value + 0.2))} aria-label="Zoom in">+</button></div>
    <div class="pdf-pages">{Array.from({ length: document.numPages }, (_, index) => <PdfPage key={index + 1} document={document} pageNumber={index + 1} zoom={zoom} />)}</div>
  </main>;
}

function PdfPage({ document, pageNumber, zoom }: { document: PDFDocumentProxy; pageNumber: number; zoom: number }) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rendered = useRef(false);
  useEffect(() => {
    rendered.current = false;
    const target = container.current;
    if (!target || rendered.current) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting) || rendered.current) return;
      rendered.current = true;
      observer.disconnect();
      void document.getPage(pageNumber).then(page => {
        const viewport = page.getViewport({ scale: zoom });
        const surface = canvas.current;
        if (!surface) return;
        const context = surface.getContext('2d');
        if (!context) return;
        surface.width = viewport.width;
        surface.height = viewport.height;
        surface.style.width = `${viewport.width}px`;
        surface.style.height = `${viewport.height}px`;
        void page.render({ canvasContext: context, viewport }).promise;
      });
    }, { rootMargin: '500px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [document, pageNumber, zoom]);
  return <div class="pdf-page" ref={container} aria-label={`PDF page ${pageNumber}`}><canvas ref={canvas} /></div>;
}
