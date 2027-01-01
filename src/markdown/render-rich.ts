import DOMPurify from 'dompurify';
import type { NoteFile } from '../files/file-list';
import { renderMarkdown } from './render';

type RichBlock = { kind: 'math'; source: string; display: boolean } | { kind: 'diagram' | 'code'; source: string; language: string };

export async function renderRichMarkdown(source: string, files?: NoteFile[], currentPath?: string): Promise<string> {
  const blocks: RichBlock[] = [];
  let serial = 0;
  const marker = () => `RICHNOTEPLACEHOLDER${serial++}END`;
  let prepared = source.replace(/^ {0,3}(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^ {0,3}\1[ \t]*(?=\n|$)/gm, (_whole, _fence: string, info: string, body: string) => {
    const language = info.trim().split(/[ \t]+/, 1)[0]?.toLowerCase() ?? '';
    const token = marker();
    blocks.push({ kind: language === 'mermaid' ? 'diagram' : 'code', source: body, language });
    return `\n${token}\n`;
  });
  prepared = prepared.replace(/(`+)([^`\n]*?)\1/g, whole => {
    const token = marker();
    blocks.push({ kind: 'code', source: whole, language: '' });
    return token;
  });

  const hasMath = /(?<!\$)\$(?!\$)[^\s$][^$\n]*?[^\s$]\$(?![\d$])|(?<!\$)\$(?!\$)[^\s$]\$(?![\d$])|\$\$[\s\S]+?\$\$/m.test(prepared);
  const hasDiagram = blocks.some(block => block.kind === 'diagram');
  const [temml, pele] = await Promise.all([
    hasMath ? import('temml') : Promise.resolve(null),
    hasDiagram ? import('pele/lazy') : Promise.resolve(null),
  ]);

  prepared = prepared.replace(/\$\$([\s\S]+?)\$\$|(?<!\$)\$(?!\$)([^\s$](?:[^$\n]*?[^\s$])?)\$(?![\d$])/g, (whole, displayTex: string | undefined, inlineTex: string | undefined) => {
    const tex = displayTex ?? inlineTex;
    if (!temml || tex === undefined) return whole;
    const token = marker();
    blocks.push({ kind: 'math', source: tex, display: displayTex !== undefined });
    return token;
  });

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    if (block.kind !== 'code') continue;
    const token = `RICHNOTEPLACEHOLDER${index}END`;
    prepared = prepared.replace(token, block.source);
  }

  let rendered = (renderMarkdown as (markdown: string, noteFiles?: NoteFile[], notePath?: string) => string)(prepared, files, currentPath);
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const token = `RICHNOTEPLACEHOLDER${index}END`;
    let replacement: string;
    if (block.kind === 'math') {
      try {
        const output = temml!.default.renderToString(block.source, { displayMode: block.display, throwOnError: true, trust: false });
        replacement = `<span class="math-scroll${block.display ? ' math-display' : ''}">${output}</span>`;
      } catch {
        replacement = `<code>${escapeHtml(block.display ? `$$${block.source}$$` : `$${block.source}$`)}</code>`;
      }
    } else if (block.kind === 'diagram') {
      try {
        const svg = inlineStyleFreeSvg((await pele!.renderAsync(block.source, { links: false, images: false, maxWidth: 640 })).svg);
        replacement = `<div class="diagram-scroll">${svg}</div>`;
      } catch {
        replacement = `<pre class="diagram-error"><code>${escapeHtml(block.source)}</code></pre>`;
      }
    } else {
      replacement = '';
    }
    const escapedToken = escapeHtml(token);
    rendered = rendered.replace(`<p>${escapedToken}</p>`, replacement).replace(escapedToken, replacement);
  }
  return DOMPurify.sanitize(rendered, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'foreignObject'],
    FORBID_ATTR: ['style'],
  });
}

function inlineStyleFreeSvg(svg: string): string {
  const variables: Record<string, string> = {
    '--_bg': 'var(--pele-bg, #fff)',
    '--_fg': 'var(--pele-fg, #1f1f1f)',
    '--_m': 'var(--pele-muted, #6e6e6e)',
    '--_l': 'var(--pele-line, #1f1f1f)',
    '--_s': 'var(--pele-surface, #f3f3f3)',
    '--_a': 'var(--pele-surface-alt, #e6e6e6)',
    '--_b': 'var(--pele-border, #8a8a8a)',
    '--_c': 'var(--pele-accent, #5b7bd5)',
    '--_r': 'var(--pele-radius, 4px)',
    '--_fm': 'var(--pele-font-mono, monospace)',
  };
  return svg.replace(/var\((--_[a-z]+)\)/g, (_match, name: string) => variables[name] ?? 'initial');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}
