import type { Token } from 'markdown-it';
import { allTokens, escapeHtml, stripBlockContainers } from './enricher';
import type { MarkdownEnricher, MarkdownEnricherLoader } from './render';

export const diagramEnricherLoader: MarkdownEnricherLoader = {
  matchesSource: sourceMayContainMermaid,
  load: async () => diagramEnricher,
};

const diagramEnricher: MarkdownEnricher = {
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
  hasRelevantTokens(tokens) {
    return allTokens(tokens).some(isMermaidFence);
  },
  async enrich(tokens, _markdown) {
    const diagrams = allTokens(tokens).filter(isMermaidFence);
    if (!diagrams.length) return;
    // Pele stays out of notes without Mermaid; lazy entry loads only the detected diagram type.
    const pele = await import('pele/lazy');
    for (const token of diagrams) {
      try {
        const svg = (await pele.renderAsync(token.content, { links: false, images: false, maxWidth: 640 })).svg;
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

function sourceMayContainMermaid(source: string): boolean {
  let fence: { marker: string; length: number } | null = null;
  for (const originalLine of source.split('\n')) {
    const line = stripBlockContainers(originalLine);
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1]![0] === fence.marker && fenceMatch[1]!.length >= fence.length && !fenceMatch[2]!.trim()) fence = null;
      continue;
    }
    if (!fenceMatch) continue;
    if (/^\s*mermaid(?:\s|$)/i.test(fenceMatch[2]!)) return true;
    fence = { marker: fenceMatch[1]![0]!, length: fenceMatch[1]!.length };
  }
  return false;
}

function inlineStyleFreeSvg(svg: string): string {
  const variables: Record<string, string> = {
    '--_bg': 'var(--pele-bg, #fff)', '--_fg': 'var(--pele-fg, #1f1f1f)', '--_m': 'var(--pele-muted, #6e6e6e)',
    '--_l': 'var(--pele-line, #1f1f1f)', '--_s': 'var(--pele-surface, #f3f3f3)', '--_a': 'var(--pele-surface-alt, #e6e6e6)',
    '--_b': 'var(--pele-border, #8a8a8a)', '--_c': 'var(--pele-accent, #5b7bd5)', '--_r': 'var(--pele-radius, 4px)',
    '--_fm': 'var(--pele-font-mono, monospace)',
  };
  return svg.replace(/var\((--_[a-z]+)\)/g, (_match, name: string) => variables[name] ?? 'initial');
}
