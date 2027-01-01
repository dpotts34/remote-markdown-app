import type MarkdownIt from 'markdown-it';
import { noteRoute, resolveNoteLink } from './resolve-note-link';
import type { NoteFile } from '../files/file-list';

export function noteLinks(md: MarkdownIt): void {
  md.core.ruler.push('relative_note_links', state => {
    const context = state.env as { files?: NoteFile[]; currentPath?: string };
    if (!context.files || !context.currentPath) return;
    const files = context.files;
    const currentPath = context.currentPath;
    function rewrite(tokens: typeof state.tokens): void {
      for (const token of tokens) {
        if (token.type === 'link_open') {
          const href = token.attrGet('href');
          if (href && /^\.\.?\//.test(href)) {
            const [path, fragment] = href.split('#', 2);
            if (/\.md$/i.test(path)) {
              const resolved = resolveNoteLink(path, files, currentPath);
              if (!resolved) token.attrSet('class', `${token.attrGet('class') ?? ''} is-missing`.trim());
              else {
                token.attrSet('href', noteRoute(resolved.path, fragment ? decodeURIComponent(fragment) : undefined));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link`.trim());
              }
            }
          }
        }
        if (token.children) rewrite(token.children);
      }
    }
    rewrite(state.tokens);
  });
}
