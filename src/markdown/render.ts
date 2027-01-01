import MarkdownIt, { type Token } from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import type { NoteFile } from '../files/file-list';
import { sanitizeMarkdown } from './sanitize';
import { wikilinks } from './wikilinks';
import { embedPlaceholders } from './embed-placeholders';
import { noteLinks } from './note-links';
import { callouts } from './callouts';
import { obsidianInline } from './obsidian-inline';
import { headingAnchors } from './heading-anchors';
import { taskSourceLines } from './task-source-lines';

export interface MarkdownEnricher {
  register(markdown: MarkdownIt): void;
  hasRelevantTokens(tokens: Token[]): boolean;
  enrich(tokens: Token[], markdown: MarkdownIt): Promise<void>;
}

function createMarkdown(enrichers: MarkdownEnricher[] = []): MarkdownIt {
  const markdown = new MarkdownIt({ html: false, linkify: true, breaks: false }).use(taskLists, { enabled: false });
  markdown.use(embedPlaceholders).use(wikilinks).use(noteLinks).use(callouts).use(obsidianInline).use(headingAnchors).use(taskSourceLines);
  markdown.disable('image');
  markdown.validateLink = value => {
    const relative = value.startsWith('./') || value.startsWith('../');
    if (relative && value.split('#', 1)[0].toLowerCase().endsWith('.md')) return true;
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
  const values: string[] = [];
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^([\w.-]+):\s*(.*)$/.exec(line);
    if (!item) continue;
    const value = item[2].replace(/^['"]|['"]$/g, '').trim();
    values.push(`<dt>${escapeHtml(item[1])}</dt><dd>${escapeHtml(value)}</dd>`);
  }
  return { source: source.slice(match[0].length), properties: values.length ? `<details class="markdown-properties"><summary>Properties</summary><dl>${values.join('')}</dl></details>` : '', lineOffset: match[0].split(/\r?\n/).length - 1 };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

export function renderMarkdown(source: string, files?: NoteFile[], currentPath?: string): string {
  const document = propertiesBlock(source);
  const markdown = createMarkdown();
  const environment = { files, currentPath, sourceLineOffset: document.lineOffset };
  const tokens = markdown.parse(document.source, environment);
  const rendered = markdown.renderer.render(tokens, markdown.options, environment);
  return sanitizeMarkdown(document.properties + rendered);
}

export async function renderMarkdownAsync(
  source: string,
  files?: NoteFile[],
  currentPath?: string,
  enrichers: readonly MarkdownEnricher[] = [],
): Promise<string> {
  const document = propertiesBlock(source);
  const markdown = createMarkdown([...enrichers]);
  const environment = { files, currentPath, sourceLineOffset: document.lineOffset };
  const tokens = markdown.parse(document.source, environment);
  for (const enricher of enrichers) {
    if (enricher.hasRelevantTokens(tokens)) await enricher.enrich(tokens, markdown);
  }
  return sanitizeMarkdown(document.properties + markdown.renderer.render(tokens, markdown.options, environment));
}
