import type MarkdownIt from 'markdown-it';
import { noteRoute, resolveAttachmentLink, resolveNoteLink, suggestNotePath } from './resolve-note-link';
import type { NoteFile } from '../files/file-list';

function decodeFragment(fragment: string): string {
  try { return decodeURIComponent(fragment); } catch { return fragment; }
}

function attachmentRoute(path: string, fragment?: string): string {
  const pdfPage = fragment && /^page=\d+$/i.test(fragment) ? `?${fragment}` : '';
  return `#/${/\.pdf$/i.test(path) ? 'pdf' : 'image'}/${encodeURIComponent(path)}${pdfPage}`;
}

export function noteLinks(md: MarkdownIt): void {
  md.core.ruler.push('relative_note_links', state => {
    const context = state.env as { files?: NoteFile[]; currentPath?: string };
    if (!context.files || !context.currentPath) return;
    const { files, currentPath } = context;
    function rewrite(tokens: typeof state.tokens): void {
      for (const token of tokens) {
        if (token.type === 'link_open') {
          const href = token.attrGet('href');
          if (href?.startsWith('#') && !href.startsWith('#/') && context.currentPath) {
            token.attrSet('href', noteRoute(context.currentPath, decodeFragment(href.slice(1))));
            token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link`.trim());
          } else if (href && !href.startsWith('/') && !href.startsWith('#') && !href.includes(':')) {
            const fragmentIndex = href.indexOf('#');
            const path = fragmentIndex < 0 ? href : href.slice(0, fragmentIndex);
            const fragment = fragmentIndex < 0 ? undefined : decodeFragment(href.slice(fragmentIndex + 1));
            if (/\.(?:pdf|png|jpe?g|gif|webp|bmp|ico|svg|avif|heic)$/i.test(path)) {
              const resolved = resolveAttachmentLink(path, files, currentPath);
              if (!resolved) {
                token.attrSet('href', attachmentRoute(path, fragment));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link is-missing`.trim());
              } else {
                token.attrSet('href', attachmentRoute(resolved.path, fragment));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link`.trim());
              }
            } else if (/\.md$/i.test(path)) {
              const resolved = resolveNoteLink(path, files, currentPath);
              if (!resolved) {
                token.attrSet('href', noteRoute(suggestNotePath(path, files, currentPath)));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link is-missing`.trim());
              } else {
                token.attrSet('href', noteRoute(resolved.path, fragment));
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
