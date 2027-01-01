import type MarkdownIt from 'markdown-it';

export function tags(md: MarkdownIt): void {
  md.inline.ruler.before('emphasis', 'obsidian_tag', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '#' || silent || (start > 0 && /[\w/]/u.test(state.src[start - 1]))) return false;
    const match = /^#[\p{L}\p{N}_/-]+/u.exec(state.src.slice(start));
    if (!match || !/[^\p{N}]/u.test(match[0].slice(1))) return false;
    const token = state.push('html_inline', '', 0);
    token.content = `<span class="obsidian-tag">${md.utils.escapeHtml(match[0])}</span>`;
    state.pos += match[0].length;
    return true;
  });
}
