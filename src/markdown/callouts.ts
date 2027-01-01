import type MarkdownIt from 'markdown-it';

export function callouts(md: MarkdownIt): void {
  md.core.ruler.push('obsidian_callouts', state => {
    const tokens = state.tokens;
    for (let index = 0; index < tokens.length; index++) {
      const open = tokens[index];
      if (open.type !== 'blockquote_open') continue;
      const first = tokens[index + 1];
      if (first?.type !== 'paragraph_open' || tokens[index + 2]?.type !== 'inline') continue;
      const inline = tokens[index + 2];
      const match = /^\[!([\w-]+)\]([+-])?[ \t]*([^\r\n]*)(?:\r?\n)?/.exec(inline.content);
      if (!match) continue;
      const type = match[1].toLowerCase();
      const title = match[3].trim();
      open.attrSet('class', `markdown-callout callout-${type}`);
      open.attrSet('data-callout-type', type);
      open.attrSet('data-callout-title', title);
      open.attrSet('data-callout-fold', match[2] ?? '');
      inline.content = inline.content.slice(match[0].length);
      inline.children = [];
      md.inline.parse(inline.content, md, state.env, inline.children);
      if (!inline.content) tokens.splice(index + 1, 3);
    }
  });
  md.renderer.rules.blockquote_open = (tokens, index, _options, _env, _renderer) => {
    const token = tokens[index];
    if (!token.attrGet('class')?.includes('markdown-callout')) return '<blockquote>';
    const fold = token.attrGet('data-callout-fold');
    const type = `<span class="callout-type">${md.utils.escapeHtml(token.attrGet('data-callout-type') ?? '')}</span>`;
    const titleText = token.attrGet('data-callout-title');
    const title = titleText ? `<span class="callout-title">${md.utils.escapeHtml(titleText)}</span>` : '';
    if (!fold) return `<aside class="${token.attrGet('class')}"><div class="callout-heading">${type}${title}</div><div class="markdown-callout-content">`;
    const open = fold === '+' ? ' open' : '';
    return `<aside class="${token.attrGet('class')}"><details${open}><summary>${type}${title}</summary><div class="markdown-callout-content">`;
  };
  md.renderer.rules.blockquote_close = (tokens, index, _options, _renderer) => {
    let depth = 0;
    let open: typeof tokens[number] | undefined;
    for (let position = index - 1; position >= 0; position--) {
      if (tokens[position].type === 'blockquote_close') depth++;
      else if (tokens[position].type === 'blockquote_open') {
        if (depth === 0) { open = tokens[position]; break; }
        depth--;
      }
    }
    if (open?.attrGet('class')?.includes('markdown-callout')) return open.attrGet('data-callout-fold') ? '</div></details></aside>' : '</div></aside>';
    return '</blockquote>';
  };
}
