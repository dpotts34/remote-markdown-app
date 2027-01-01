import type MarkdownIt from 'markdown-it';

export function highlights(md: MarkdownIt): void {
  md.inline.ruler.before('emphasis', 'obsidian_highlight', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== '==' || silent) return false;
    const end = state.src.indexOf('==', start + 2);
    if (end <= start + 2) return false;
    const token = state.push('obsidian_highlight', 'mark', 0);
    token.content = state.src.slice(start + 2, end);
    state.pos = end + 2;
    return true;
  });
  md.renderer.rules.obsidian_highlight = (tokens, index, _options, environment) => `<mark>${md.renderInline(tokens[index].content, environment)}</mark>`;
}
