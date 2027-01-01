import type MarkdownIt from 'markdown-it';

export function comments(md: MarkdownIt): void {
  md.core.ruler.push('obsidian_comments', state => {
    let hidden = false;
    for (const token of state.tokens) {
      if (token.type !== 'inline' || !token.children) continue;
      const children = [];
      for (const child of token.children) {
        if (child.type !== 'text') {
          if (!hidden) children.push(child);
          continue;
        }
        let text = child.content;
        let visible = '';
        while (text) {
          if (hidden) {
            const end = text.indexOf('%%');
            if (end < 0) { text = ''; continue; }
            text = text.slice(end + 2);
            hidden = false;
          } else {
            const start = text.indexOf('%%');
            if (start < 0) { visible += text; text = ''; continue; }
            visible += text.slice(0, start);
            text = text.slice(start + 2);
            hidden = true;
          }
        }
        if (visible) {
          child.content = visible;
          children.push(child);
        }
      }
      token.children = children;
    }
  });
}
