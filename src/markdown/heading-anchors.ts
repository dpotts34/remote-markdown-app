import type MarkdownIt from 'markdown-it';

export function headingAnchors(md: MarkdownIt): void {
  md.core.ruler.push('obsidian_heading_anchors', state => {
    const counts = new Map<string, number>();
    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index];
      if (token.type !== 'heading_open') continue;
      const inline = state.tokens[index + 1];
      const text = inline?.children?.filter(child => child.type === 'text' || child.type === 'code_inline').map(child => child.content).join('') ?? '';
      const base = text.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
      const count = counts.get(base) ?? 0;
      counts.set(base, count + 1);
      token.attrSet('id', count ? `${base}-${count}` : base);
    }
    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index];
      if (token.type !== 'paragraph_open' || !token.map) continue;
      const inline = state.tokens[index + 1];
      if (inline?.type !== 'inline') continue;
      const match = /\\s+\\^(\\w[\\w-]*)\\s*$/.exec(inline.content);
      if (!match) continue;
      inline.content = inline.content.slice(0, match.index);
      inline.children = [];
      md.inline.parse(inline.content, md, state.env, inline.children);
      token.attrSet('id', `^${match[1]}`);
    }
  });
}
