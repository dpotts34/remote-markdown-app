import type MarkdownIt from 'markdown-it';
import { headingId } from './heading-id';

export function headingAnchors(md: MarkdownIt): void {
  md.core.ruler.push('obsidian_heading_anchors', state => {
    const counts = new Map<string, number>();
    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index];
      if (token.type !== 'heading_open' && token.type !== 'paragraph_open') continue;
      const inline = state.tokens[index + 1];
      if (inline?.type !== 'inline') continue;
      const block = /\s+\^(\w[\w-]*)\s*$/.exec(inline.content);
      if (block) {
        inline.content = inline.content.slice(0, block.index);
        inline.children = [];
        md.inline.parse(inline.content, md, state.env, inline.children);
        token.attrSet('id', block[1]);
      }
      if (token.type !== 'heading_open' || token.attrGet('id')) continue;
      const text = inline.children?.filter(child => child.type === 'text' || child.type === 'code_inline').map(child => child.content).join('') ?? '';
      const base = headingId(text);
      const count = counts.get(base) ?? 0;
      counts.set(base, count + 1);
      token.attrSet('id', count ? `${base}-${count}` : base);
    }
  });
}
