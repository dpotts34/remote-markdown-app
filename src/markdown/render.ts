import MarkdownIt, { type Token } from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import { isImage, isNote, isPdf } from '../files/file-kind';
import type { RepoEntry } from '../files/file-list';
import { escapeHtml } from './enricher';
import { resolveAttachmentLink } from './resolve-note-link';
import { sanitizeMarkdown } from './sanitize';
import { wikilinks } from './wikilinks';
import { embedPlaceholders } from './embed-placeholders';
import { noteLinks } from './note-links';
import { callouts } from './callouts';
import { highlights } from './highlights';
import { tags } from './tags';
import { comments } from './comments';
import { headingAnchors } from './heading-anchors';
import { taskSourceLines } from './task-source-lines';

export interface MarkdownEnricher {
  register(markdown: MarkdownIt): void;
  enrich(tokens: Token[]): Promise<void>;
}

function createMarkdown(enrichers: MarkdownEnricher[] = []): MarkdownIt {
  const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true }).use(taskLists, { enabled: false });
  markdown.linkify.set({ fuzzyLink: false });
  markdown.use(embedPlaceholders).use(wikilinks).use(noteLinks).use(callouts).use(highlights).use(tags).use(comments).use(headingAnchors).use(taskSourceLines);

  markdown.validateLink = value => {
    if (value.startsWith('#')) return true;
    const pathname = value.split(/[?#]/, 1)[0];
    if (!value.startsWith('/') && !value.includes(':') && (isNote(pathname) || isImage(pathname) || isPdf(pathname))) return true;
    try {
      const link = new URL(value, location.href);
      return ['http:', 'https:', 'mailto:'].includes(link.protocol) && /^(https?:\/\/|mailto:)/i.test(value);
    } catch {
      return false;
    }
  };
  markdown.renderer.rules.link_open = (tokens, index, options, _environment, renderer) => {
    const link = tokens[index];
    if (!link.attrGet('class')?.includes('internal-link') && !link.attrGet('class')?.includes('is-missing')) {
      link.attrSet('target', '_blank');
      link.attrSet('rel', 'noopener noreferrer');
    }
    return renderer.renderToken(tokens, index, options);
  };
  for (const enricher of enrichers) enricher.register(markdown);
  return markdown;
}

function propertiesBlock(source: string): { source: string; properties: string; lineOffset: number } {
  const match = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(source);
  if (!match) return { source, properties: '', lineOffset: 0 };
  const raw = match[1];
  const properties = parseProperties(raw);
  const content = properties
    ? `<dl>${properties.map(([key, values]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(values.join(', '))}</dd>`).join('')}</dl>`
    : `<pre>${escapeHtml(raw)}</pre>`;
  return {
    source: source.slice(match[0].length),
    properties: `<details class="markdown-properties"><summary>Properties</summary>${content}</details>`,
    lineOffset: match[0].split(/\r?\n/).length - 1,
  };
}

function parseProperties(raw: string): Array<[string, string[]]> | null {
  const properties: Array<[string, string[]]> = [];
  let current: [string, string[]] | undefined;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const listItem = /^\s+-\s+(.+)$/.exec(line);
    if (listItem) {
      if (!current || current[1].length) return null;
      current[1].push(listItem[1].trim());
      continue;
    }
    const item = /^([\w.-]+):(?:\s*(.*))?$/.exec(line);
    if (!item) return null;
    const value = (item[2] ?? '').trim();
    if ((value.startsWith('[') && !value.endsWith(']')) || (value.startsWith('{') && !value.endsWith('}'))) return null;
    current = [item[1], value ? [value.replace(/^['"]|['"]$/g, '')] : []];
    properties.push(current);
  }
  return properties;
}

export async function renderMarkdown(
  source: string,
  files?: RepoEntry[],
  currentPath?: string,
  enrichers: readonly MarkdownEnricher[] = [],
  includeProperties = true,
): Promise<string> {
  const parsed = propertiesBlock(source);
  const markdown = createMarkdown([...enrichers]);
  const environment = { files, currentPath, sourceLineOffset: parsed.lineOffset };
  const tokens = markdown.parse(parsed.source, environment);
  if (files && currentPath) {
    prepareImages(tokens, files, currentPath);
    for (const token of tokens) if (token.children) prepareImages(token.children, files, currentPath);
  }
  for (const enricher of enrichers) await enricher.enrich(tokens);
  return sanitizeMarkdown((includeProperties ? parsed.properties : '') + markdown.renderer.render(tokens, markdown.options, environment));
}

function prepareImages(tokens: Token[], files: RepoEntry[], currentPath: string): void {
  const attachments = new Map(files.filter(file => file.type === 'blob').map(file => [file.path, file]));
  let insideLink = false;
  for (const token of tokens) {
    if (token.type === 'link_open') insideLink = true;
    if (token.type === 'link_close') insideLink = false;
    if (token.type !== 'image') continue;
    token.attrs ??= [];
    const source = token.attrGet('src') ?? '';
    const alt = token.attrGet('alt') || token.content || '';
    const size = /\|(\d+)(?:x(\d+))?$/.exec(alt);
    if (size) {
      token.attrSet('alt', alt.slice(0, size.index));
      token.attrSet('width', size[1]);
      if (size[2]) token.attrSet('height', size[2]);
    }
    const website = /^https?:\/\/([^/?#]+)/i.exec(source);
    if (website) {
      // Loading it would tell that website when the note was opened.
      const description = escapeHtml((size ? alt.slice(0, size.index) : alt) || website[1]);
      token.type = 'html_inline';
      token.tag = '';
      token.nesting = 0;
      token.content = insideLink ? description : `<a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer">${description}</a>`;
      token.attrs = null;
      continue;
    }
    const resolved = resolveAttachmentLink(source, files, currentPath);
    const file = resolved ? attachments.get(resolved.path) : undefined;
    if (!file) {
      token.type = 'text';
      token.tag = '';
      token.nesting = 0;
      token.content = `Missing attachment: ${source}`;
      token.attrs = null;
      continue;
    }
    if (!isImage(file.path)) {
      token.type = 'text';
      token.tag = '';
      token.nesting = 0;
      token.content = `Unsupported attachment: ${file.name}`;
      token.attrs = null;
      continue;
    }
    token.attrSet('data-attachment-path', file.path);
    token.attrSet('loading', 'lazy');
    token.attrSet('decoding', 'async');
    token.attrSet('alt', alt.replace(/\|(\d+)(?:x(\d+))?$/, '') || file.name);
    token.attrSet('class', 'private-attachment');
  }
}
