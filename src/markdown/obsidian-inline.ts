import type MarkdownIt from 'markdown-it';

export function obsidianInline(md: MarkdownIt): void {
  md.inline.ruler.before('emphasis', 'obsidian_highlight', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== '==' || silent) return false;
    const end = state.src.indexOf('==', start + 2);
    if (end <= start + 2) return false;
    const token = state.push('html_inline', '', 0);
    token.content = `<mark>${md.utils.escapeHtml(state.src.slice(start + 2, end))}</mark>`;
    state.pos = end + 2;
    return true;
  });
  md.inline.ruler.before('emphasis', 'obsidian_comment', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== '%%' || silent) return false;
    const end = state.src.indexOf('%%', start + 2);
    if (end < start + 2) return false;
    state.pos = end + 2;
    return true;
  });
  md.inline.ruler.before('emphasis', 'obsidian_tag', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '#' || silent || (start > 0 && /[\w/]/u.test(state.src[start - 1]))) return false;
    const match = /^#[\p{L}\p{N}_/-]+/u.exec(state.src.slice(start));
    if (!match) return false;
    const token = state.push('html_inline', '', 0);
    token.content = `<span class="obsidian-tag">${md.utils.escapeHtml(match[0])}</span>`;
    state.pos += match[0].length;
    return true;
  });
}
