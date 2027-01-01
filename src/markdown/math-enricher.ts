import type { StateBlock, StateInline } from 'markdown-it';
import { allTokens, escapeHtml, stripBlockContainers } from './enricher';
import type { MarkdownEnricher, MarkdownEnricherLoader } from './render';

const INLINE = 'obsidian_math_inline';
const BLOCK = 'obsidian_math_block';

export const mathEnricherLoader: MarkdownEnricherLoader = {
  matchesSource: sourceMayContainMath,
  load: async () => mathEnricher,
};

const mathEnricher: MarkdownEnricher = {
  register(markdown) {
    markdown.inline.ruler.before('text', INLINE, parseInlineMath);
    markdown.block.ruler.after('fence', BLOCK, parseBlockMath, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
    markdown.renderer.rules.math_inline = (tokens, index) => tokens[index]!.meta?.richHtml ?? escapeHtml(`$${tokens[index]!.content}$`);
    markdown.renderer.rules.math_block = (tokens, index) => tokens[index]!.meta?.richHtml ?? escapeHtml(`$$${tokens[index]!.content}$$`);
  },
  hasRelevantTokens(tokens) {
    return allTokens(tokens).some(token => token.type === 'math_inline' || token.type === 'math_block');
  },
  async enrich(tokens, _markdown) {
    const formulas = allTokens(tokens).filter(token => token.type === 'math_inline' || token.type === 'math_block');
    if (!formulas.length) return;
    // Temml is loaded only for formulas; its MathML output avoids KaTeX's inline styles in WebKit.
    const temml = await import('temml');
    for (const token of formulas) {
      const display = token.type === 'math_block';
      try {
        const output = temml.default.renderToString(token.content, { displayMode: display, throwOnError: true, trust: false });
        token.meta ??= {};
        token.meta.richHtml = `<span class="math-scroll${display ? ' math-display' : ''}">${output}</span>`;
      } catch {
        const source = display ? `$$${token.content}$$` : `$${token.content}$`;
        token.meta ??= {};
        token.meta.richHtml = `<code>${escapeHtml(source)}</code>`;
      }
    }
  },
};

function parseInlineMath(state: StateInline, silent: boolean): boolean {
  const source = state.src;
  const start = state.pos;
  if (source[start] !== '$' || source[start + 1] === '$' || /\s/.test(source[start + 1] ?? '')) return false;

  let close = source.indexOf('$', start + 1);
  const lineEnd = source.indexOf('\n', start + 1);
  while (close !== -1 && source[close - 1] === '\\') close = source.indexOf('$', close + 1);
  if (close <= start + 1 || (lineEnd !== -1 && close > lineEnd) || /\s/.test(source[close - 1] ?? '') || /[\d$]/.test(source[close + 1] ?? '')) return false;
  if (silent) return true;

  const token = state.push('math_inline', 'math', 0);
  token.content = source.slice(start + 1, close);
  token.markup = '$';
  state.pos = close + 1;
  return true;
}

function parseBlockMath(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine]! - state.blkIndent >= 4) return false;
  const openingStart = state.bMarks[startLine]! + state.tShift[startLine]!;
  const openingEnd = state.eMarks[startLine]!;
  if (!state.src.slice(openingStart, openingEnd).startsWith('$$')) return false;

  const bodyStart = openingStart + 2;
  let close = state.src.indexOf('$$', bodyStart);
  let closeLine = startLine;
  while (close !== -1 && close >= state.eMarks[closeLine]!) {
    closeLine += 1;
    if (closeLine >= endLine) return false;
    close = state.src.indexOf('$$', state.bMarks[closeLine]! + state.tShift[closeLine]!);
  }
  if (close === -1 || state.src.slice(close + 2, state.eMarks[closeLine]!).trim()) return false;
  if (silent) return true;

  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = state.src.slice(bodyStart, close).trim();
  token.map = [startLine, closeLine + 1];
  token.markup = '$$';
  state.line = closeLine + 1;
  return true;
}

function sourceMayContainMath(source: string): boolean {
  let fence: { marker: string; length: number } | null = null;
  let inlineTicks = 0;
  for (const originalLine of source.split('\n')) {
    const line = stripBlockContainers(originalLine);
    if (!fence && (line.startsWith('    ') || line.startsWith('\t'))) continue;
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1]![0] === fence.marker && fenceMatch[1]!.length >= fence.length && !fenceMatch[2]!.trim()) fence = null;
      continue;
    }
    if (fenceMatch) {
      fence = { marker: fenceMatch[1]![0]!, length: fenceMatch[1]!.length };
      continue;
    }
    if (!inlineTicks && line.trimStart().startsWith('$$')) return true;
    const candidate = inlineMathCandidate(line, inlineTicks);
    inlineTicks = candidate.openTicks;
    if (candidate.found) return true;
  }
  return false;
}

function inlineMathCandidate(line: string, openTicks: number): { found: boolean; openTicks: number } {
  let position = 0;
  if (openTicks) {
    const close = line.indexOf('`'.repeat(openTicks));
    if (close === -1) return { found: false, openTicks };
    position = close + openTicks;
    openTicks = 0;
  }
  while (position < line.length) {
    if (line[position] === '`') {
      let length = 1;
      while (line[position + length] === '`') length += 1;
      const close = line.indexOf('`'.repeat(length), position + length);
      if (close === -1) return { found: false, openTicks: length };
      position = close + length;
      continue;
    }
    if (line[position] === '\\') {
      position += 2;
      continue;
    }
    if (line[position] === '$' && line[position + 1] !== '$' && !/\s/.test(line[position + 1] ?? '')) {
      const close = line.indexOf('$', position + 1);
      if (close > position + 1 && !/\s/.test(line[close - 1] ?? '') && !/[\d$]/.test(line[close + 1] ?? '')) return { found: true, openTicks: 0 };
    }
    position += 1;
  }
  return { found: false, openTicks: 0 };
}
