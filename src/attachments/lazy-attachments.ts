import type { NoteFile } from '../files/file-list';
import { getAttachment, getBlob } from '../github/api';
import { diagramEnricher } from '../markdown/diagram-enricher';
import { headingId } from '../markdown/heading-id';
import { mathEnricher } from '../markdown/math-enricher';
import { noteRoute } from '../markdown/resolve-note-link';
import { renderMarkdownAsync } from '../markdown/render';

interface Options {
  owner: string;
  repo: string;
  token: string;
  files: NoteFile[];
  currentPath: string;
  cache: Map<string, Promise<Blob>>;
  noteCache: Map<string, Promise<string>>;
}

const MAX_EMBED_DEPTH = 4;

export function observeAttachments(root: HTMLElement, options: Options): () => void {
  const urls = new Set<string>();
  let active = true;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const element = entry.target;
      observer.unobserve(element);
      if (element instanceof HTMLImageElement) void loadImage(element);
      else if (element instanceof HTMLElement && element.classList.contains('embedded-note-placeholder')) {
        const chain = JSON.parse(element.dataset.embedChain ?? JSON.stringify([options.currentPath])) as string[];
        void loadEmbeddedNote(element, chain, Number(element.dataset.embedDepth ?? 0));
      }
    }
  }, { rootMargin: '300px 0px' });

  function observeWithin(container: ParentNode) {
    container.querySelectorAll<HTMLImageElement>('img.private-attachment[data-attachment-path]').forEach(image => observer.observe(image));
    container.querySelectorAll<HTMLElement>('.embedded-note-placeholder[data-embed-path]').forEach(embed => observer.observe(embed));
  }

  async function loadImage(image: HTMLImageElement) {
    const path = image.dataset.attachmentPath;
    const file = options.files.find(item => item.type === 'blob' && item.path === path);
    if (!file) return;
    let blob = options.cache.get(file.sha);
    if (!blob) {
      blob = getAttachment(options.owner, options.repo, file.sha, options.token, imageType(file.path));
      options.cache.set(file.sha, blob);
    }
    try {
      const content = await blob;
      if (!active) return;
      const url = URL.createObjectURL(content);
      urls.add(url);
      image.src = url;
    } catch {
      if (active) image.replaceWith(document.createTextNode(`Could not load attachment: ${file.name}`));
    }
  }

  async function loadEmbeddedNote(embed: HTMLElement, chain: string[], depth: number) {
    const path = embed.dataset.embedPath ?? '';
    const title = embed.dataset.embedTitle ?? path;
    const file = options.files.find(item => item.type === 'blob' && item.path === path && item.path.toLowerCase().endsWith('.md'));
    if (!file) {
      embed.textContent = `Missing embedded note: ${title}`;
      return;
    }
    const link = document.createElement('a');
    link.className = 'internal-link';
    link.href = noteRoute(file.path, embed.dataset.embedHeading);
    link.textContent = title;
    if (chain.includes(file.path) || depth >= MAX_EMBED_DEPTH) {
      embed.replaceChildren(link);
      return;
    }
    try {
      let content = options.noteCache.get(file.sha);
      if (!content) {
        content = getBlob(options.owner, options.repo, file.sha, options.token);
        options.noteCache.set(file.sha, content);
      }
      const markdown = await content;
      const section = selectSection(markdown, embed.dataset.embedHeading ?? '');
      const html = await renderMarkdownAsync(section, options.files, file.path, [mathEnricher, diagramEnricher]);
      if (!active) return;
      embed.replaceChildren(link);
      const body = document.createElement('div');
      body.className = 'embedded-note-body';
      body.innerHTML = html;
      body.querySelectorAll('input[type=\"checkbox\"]').forEach(checkbox => checkbox.setAttribute('data-embedded', 'true'));
      embed.append(body);
      const nextChain = [...chain, file.path];
      body.querySelectorAll<HTMLElement>('.embedded-note-placeholder[data-embed-path]').forEach(nested => {
        nested.dataset.embedChain = JSON.stringify(nextChain);
        nested.dataset.embedDepth = String(depth + 1);
      });
      observeWithin(body);
    } catch {
      if (active) embed.textContent = `Could not load embedded note: ${title}`;
    }
  }

  observeWithin(root);
  return () => {
    active = false;
    observer.disconnect();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  };
}

function selectSection(source: string, heading: string): string {
  if (!heading) return source;
  if (heading.startsWith('^')) {
    const block = heading.slice(1);
    return source.split(/\r?\n/).find(line => line.trimEnd().endsWith(`^${block}`)) ?? source;
  }
  const lines = source.split(/\r?\n/);
  const requested = headingId(heading);
  const start = lines.findIndex(line => {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    return match ? headingId(match[2]) === requested : false;
  });
  if (start < 0) return source;
  const level = /^#+/.exec(lines[start])![0].length;
  let end = start + 1;
  while (end < lines.length && !new RegExp(`^#{1,${level}}\\s`).test(lines[end])) end += 1;
  return lines.slice(start, end).join('\n');
}

function imageType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'jpg') return 'image/jpeg';
  return `image/${extension}`;
}
