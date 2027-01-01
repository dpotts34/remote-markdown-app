import type MarkdownIt from 'markdown-it';

export function embedPlaceholders(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'embed_placeholder', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 3) !== '![[') return false;
    const end = state.src.indexOf(']]', start + 3);
    if (end < 0) return false;
    if (!silent) {
      const token = state.push('text', '', 0);
      token.content = state.src.slice(start, end + 2);
    }
    state.pos = end + 2;
    return true;
  });
}
