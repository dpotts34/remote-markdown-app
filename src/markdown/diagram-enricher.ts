import type { Token } from 'markdown-it';
import { allTokens, escapeHtml } from './enricher';
import type { MarkdownEnricher } from './render';

export const diagramEnricher: MarkdownEnricher = {
  register(markdown) {
    const renderFence = markdown.renderer.rules.fence;
    markdown.renderer.rules.fence = (tokens, index, options, environment, renderer) => {
      const token = tokens[index]!;
      if (!isMermaidFence(token)) {
        return renderFence ? renderFence(tokens, index, options, environment, renderer) : `<pre><code>${escapeHtml(token.content)}</code></pre>\n`;
      }
      return token.meta?.richHtml ?? `<pre class="diagram-error"><code>${escapeHtml(token.content)}</code></pre>\n`;
    };
  },
  async enrich(tokens) {
    const diagrams = allTokens(tokens).filter(isMermaidFence);
    if (!diagrams.length) return;
    // Pele stays out of notes without Mermaid; lazy entry loads only the detected diagram type.
    const pele = await import('pele/lazy');
    for (const token of diagrams) {
      try {
        const svg = (await pele.renderAsync(decodeEntities(token.content), { links: false, images: false, maxWidth: 640 })).svg;
        token.meta ??= {};
        token.meta.richHtml = `<div class="diagram-scroll">${inlineStyleFreeSvg(svg)}</div>`;
      } catch {
        token.meta ??= {};
        token.meta.richHtml = `<pre class="diagram-error"><code>${escapeHtml(token.content)}</code></pre>`;
      }
    }
  },
};

function isMermaidFence(token: Token): boolean {
  return token.type === 'fence' && token.info.trim().toLowerCase().split(/[ \t]+/, 1)[0] === 'mermaid';
}

/** Mermaid labels may use any HTML entity, but Pele only knows some. Those that could end a label are left to Pele. */
function decodeEntities(source: string): string {
  const decoder = document.createElement('textarea');
  return source.replace(/&[a-z][a-z0-9]*;/gi, entity => {
    decoder.innerHTML = entity;
    return /[<>&"']/.test(decoder.value) ? entity : decoder.value;
  });
}

const STYLE_ATTRIBUTES = new Set([
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'rx', 'ry',
  'font-weight', 'font-style', 'font-size', 'text-decoration',
]);

/** The app's security policy blocks inline styles, so a diagram's own colours and lines become SVG attributes. */
function inlineStyleFreeSvg(svg: string): string {
  const variables: Record<string, string> = {
    '--_bg': 'var(--pele-bg, #fff)', '--_fg': 'var(--pele-fg, #1f1f1f)', '--_m': 'var(--pele-muted, #6e6e6e)',
    '--_l': 'var(--pele-line, #1f1f1f)', '--_s': 'var(--pele-surface, #f3f3f3)', '--_a': 'var(--pele-surface-alt, #e6e6e6)',
    '--_b': 'var(--pele-border, #8a8a8a)', '--_c': 'var(--pele-accent, #5b7bd5)', '--_r': 'var(--pele-radius, 4px)',
    '--_fm': 'var(--pele-font-mono, monospace)', '--_w': 'var(--pele-font-weight, 400)',
    '--_hw': 'var(--pele-heading-weight, 700)', '--_tw': 'var(--pele-title-weight, 700)',
  };
  const root = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg')!;
  for (const element of root.querySelectorAll('[style]')) {
    for (const declaration of element.getAttribute('style')!.split(';')) {
      const [name, value] = declaration.split(/:(.*)/s).map(part => part?.trim());
      if (!name || !value || !STYLE_ATTRIBUTES.has(name) || (name === 'rx' && value.startsWith('var('))) continue;
      element.setAttribute(name, value.replace(/\s*!important$/i, ''));
    }
    element.removeAttribute('style');
  }
  return root.outerHTML.replace(/var\((--_[a-z]+)\)/g, (_match, name: string) => variables[name] ?? 'initial');
}
