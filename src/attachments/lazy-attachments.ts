import MarkdownIt, { type Token } from 'markdown-it';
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
  urls: Map<string, string>;
  noteCache: Map<string, Promise<string>>;
}

const MAX_EMBED_DEPTH = 4;
const sectionParser = new MarkdownIt({ html: false });

export function observeAttachments(root: HTMLElement, options: Options): () => void {
  const filesByPath = new Map(options.files.filter(item => item.type === 'blob').map(file => [file.path, file]));
  let active = true;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const element = entry.target;
      if (element instanceof HTMLElement && element.dataset.loading === 'true') continue;
      if (element instanceof HTMLElement) element.dataset.loading = 'true';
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
    const file = path ? filesByPath.get(path) : undefined;
    if (!file) return;
    let blob = options.cache.get(file.sha);
    if (!blob) {
      blob = getAttachment(options.owner, options.repo, file.sha, options.token, imageType(file.path));
      options.cache.set(file.sha, blob);
    }
    try {
      const content = await blob;
      if (!active) return;
      let url = options.urls.get(file.sha);
      if (!url) {
        url = URL.createObjectURL(content);
        options.urls.set(file.sha, url);
      }
      const topBeforeLoad = image.getBoundingClientRect().top;
      image.addEventListener('load', () => {
        if (topBeforeLoad < 0) {
          const shift = image.getBoundingClientRect().top - topBeforeLoad;
          if (shift) window.scrollBy(0, shift);
        }
      }, { once: true });
      observer.unobserve(image);
      image.src = url;
      delete image.dataset.loading;
    } catch {
      options.cache.delete(file.sha);
      if (active) {
        image.alt = `Could not load attachment: ${file.name}`;
        image.removeAttribute('src');
        delete image.dataset.loading;
      }
    }
  }

  async function loadEmbeddedNote(embed: HTMLElement, chain: string[], depth: number) {
    const path = embed.dataset.embedPath ?? '';
    const title = embed.dataset.embedTitle ?? path;
    const file = path ? filesByPath.get(path) : undefined;
    if (!file || !file.path.toLowerCase().endsWith('.md')) {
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
      const html = await renderMarkdownAsync(section, options.files, file.path, [mathEnricher, diagramEnricher], false);
      if (!active) return;
      observer.unobserve(embed);
      delete embed.dataset.loading;
      embed.replaceChildren(link);
      const body = document.createElement('div');
      body.className = 'embedded-note-body';
      body.innerHTML = html;
      body.querySelectorAll('input[type="checkbox"]').forEach(checkbox => checkbox.setAttribute('data-embedded', 'true'));
      embed.append(body);
      const nextChain = [...chain, file.path];
      body.querySelectorAll<HTMLElement>('.embedded-note-placeholder[data-embed-path]').forEach(nested => {
        nested.dataset.embedChain = JSON.stringify(nextChain);
        nested.dataset.embedDepth = String(depth + 1);
      });
      observeWithin(body);
    } catch {
      options.noteCache.delete(file.sha);
      if (active) {
        embed.textContent = `Could not load embedded note: ${title}`;
        delete embed.dataset.loading;
      }
    }
  }

  observeWithin(root);
  return () => {
    active = false;
    observer.disconnect();
  };
}

function selectSection(source: string, heading: string): string {
  if (!heading) return source;
  const tokens = sectionParser.parse(source, {});
  const lines = source.split(/\r?\n/);
  if (heading.startsWith('^')) {
    const block = heading.slice(1);
    let targetLine = -1;
    function search(items: Token[]) {
      for (const token of items) {
        if (token.type === 'inline' && token.content.trimEnd().endsWith(`^${block}`) && token.map) targetLine = token.map[0];
        if (token.children) search(token.children);
      }
    }
    search(tokens);
    if (targetLine < 0) return `Block not found: ${block}`;
    const mapped: Token[] = [];
    function collect(items: Token[]) {
      for (const token of items) {
        if (token.map && token.map[0] <= targetLine && token.map[1] > targetLine) mapped.push(token);
        if (token.children) collect(token.children);
      }
    }
    collect(tokens);
    const blockTokens = mapped.filter(token => ['list_item_open', 'blockquote_open', 'table_open', 'fence', 'code_block', 'paragraph_open'].includes(token.type));
    const range = blockTokens.sort((left, right) => (left.map![1] - left.map![0]) - (right.map![1] - right.map![0]))[0]?.map;
    if (!range) return `Block not found: ${block}`;
    const selected = lines.slice(range[0], range[1]).join('\n');
    return selected.replace(new RegExp(`\\s*\\^${escapeRegExp(block)}\\s*$`, 'm'), '');
  }
  const requested = headingId(heading);
  const headings: Array<{ index: number; level: number; start: number }> = [];
  tokens.forEach((token, index) => {
    if (token.type !== 'heading_open' || !token.map) return;
    const inline = tokens[index + 1];
    headings.push({ index, level: Number(token.tag.slice(1)), start: token.map[0] });
    if (inline?.type === 'inline' && headingId(inline.content) === requested) headings[headings.length - 1].level *= -1;
  });
  const match = headings.findIndex(item => item.level < 0);
  if (match < 0) return `Heading not found: ${heading}`;
  const selected = headings[match];
  const level = -selected.level;
  const end = headings.slice(match + 1).find(item => item.level > 0 && item.level <= level)?.start ?? lines.length;
  return lines.slice(selected.start, end).join('\n');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function imageType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'jpg') return 'image/jpeg';
  return `image/${extension}`;
}
