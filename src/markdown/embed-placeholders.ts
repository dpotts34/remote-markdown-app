import type MarkdownIt from 'markdown-it';

export function embedPlaceholders(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'embed_placeholder', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 3) !== '![[') return false;
    const end = state.src.indexOf(']]', start + 3);
    if (end < 0) return false;
    const raw = state.src.slice(start + 3, end);
    const split = raw.lastIndexOf('|');
    const target = (split < 0 ? raw : raw.slice(0, split)).trim();
    const size = split < 0 ? '' : raw.slice(split + 1).trim();
    if (!silent && /\.pdf$/i.test(target.split('#', 1)[0])) {
      const link = state.push('link_open', 'a', 1);
      link.attrSet('href', target);
      link.attrSet('class', 'internal-link');
      state.push('text', '', 0).content = target;
      state.push('link_close', 'a', -1);
    } else if (!silent) {
      const image = state.push('image', 'img', 0);
      image.attrSet('src', target);
      image.attrSet('alt', target);
      image.content = target;
      image.children = [];
      const dimensions = /^(\d+)(?:x(\d+))?$/.exec(size);
      if (dimensions) {
        image.attrSet('width', dimensions[1]);
        if (dimensions[2]) image.attrSet('height', dimensions[2]);
      }
    }
    state.pos = end + 2;
    return true;
  });
}
