import type { StateBlock, StateInline } from 'markdown-it';
import { allTokens, escapeHtml } from './enricher';
import type { MarkdownEnricher } from './render';

const INLINE = 'obsidian_math_inline';
const BLOCK = 'obsidian_math_block';

export const mathEnricher: MarkdownEnricher = {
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
        const output = cspSafeMathMarkup(temml.default.renderToString(token.content, { displayMode: display, throwOnError: true, trust: false }));
        token.meta ??= {};
        token.meta.richHtml = `<span class="math-scroll${display ? ' math-display' : ''}">${output}</span>`;
      } catch {
        const delimiter = token.markup || '$';
        const source = `${delimiter}${token.content}${delimiter}`;
        token.meta ??= {};
        token.meta.richHtml = `<code>${escapeHtml(source)}</code>`;
      }
    }
  },
};

function cspSafeMathMarkup(markup: string): string {
  return markup
    .replace(/<mtd style="padding-left:[^"]*;padding-right:[^"]*;">/g, '<mtd class="math-matrix-cell">')
    .replace(/ style="color:(#[a-f0-9]{3,8}|[a-z]+);"/gi, ' mathcolor="$1"')
    .replace(/ style="[^"]*"/g, '');
}

function parseInlineMath(state: StateInline, silent: boolean): boolean {
  const source = state.src;
  const start = state.pos;
  if (source[start] !== '$') return false;
  const delimiter = source[start + 1] === '$' ? '$$' : '$';
  const contentStart = start + delimiter.length;
  if (/\s/.test(source[contentStart] ?? '')) return false;

  let close = source.indexOf(delimiter, contentStart);
  const lineEnd = source.indexOf('\n', contentStart);
  while (close !== -1 && isEscaped(source, close)) close = source.indexOf(delimiter, close + delimiter.length);
  const invalidClosing = delimiter === '$' ? /[\d$]/.test(source[close + 1] ?? '') : source[close + 2] === '$';
  if (close <= contentStart || (lineEnd !== -1 && close > lineEnd) || /\s/.test(source[close - 1] ?? '') || invalidClosing) return false;
  if (silent) return true;

  const token = state.push('math_inline', 'math', 0);
  token.content = source.slice(contentStart, close);
  token.markup = delimiter;
  state.pos = close + delimiter.length;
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

function isEscaped(source: string, position: number): boolean {
  let slashes = 0;
  for (let index = position - 1; index >= 0 && source[index] === '\\'; index -= 1) slashes += 1;
  return slashes % 2 === 1;
}
