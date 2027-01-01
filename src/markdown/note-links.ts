import type MarkdownIt from 'markdown-it';
import { hrefForFile } from '../routes/router';
import { isImage, isNote, isPdf } from '../files/file-kind';
import { resolveAttachmentLink, resolveNoteLink, suggestNotePath } from './resolve-note-link';
import type { RepoEntry } from '../files/file-list';

function decodeFragment(fragment: string): string {
  try { return decodeURIComponent(fragment); } catch { return fragment; }
}

export function noteLinks(md: MarkdownIt): void {
  md.core.ruler.push('relative_note_links', state => {
    const context = state.env as { files?: RepoEntry[]; currentPath?: string };
    if (!context.files || !context.currentPath) return;
    const { files, currentPath } = context;
    function rewrite(tokens: typeof state.tokens): void {
      for (const token of tokens) {
        if (token.type === 'link_open') {
          const href = token.attrGet('href');
          if (href?.startsWith('#') && !href.startsWith('#/') && context.currentPath) {
            token.attrSet('href', hrefForFile(context.currentPath, decodeFragment(href.slice(1))));
            token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link`.trim());
          } else if (href && !href.startsWith('/') && !href.startsWith('#') && !href.includes(':')) {
            const fragmentIndex = href.indexOf('#');
            const path = fragmentIndex < 0 ? href : href.slice(0, fragmentIndex);
            const fragment = fragmentIndex < 0 ? undefined : decodeFragment(href.slice(fragmentIndex + 1));
            if (isPdf(path) || isImage(path)) {
              const resolved = resolveAttachmentLink(path, files, currentPath);
              if (!resolved) {
                token.attrSet('href', hrefForFile(path, fragment));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link is-missing`.trim());
              } else {
                token.attrSet('href', hrefForFile(resolved.path, fragment));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link`.trim());
              }
            } else if (isNote(path)) {
              const resolved = resolveNoteLink(path, files, currentPath);
              if (!resolved) {
                token.attrSet('href', hrefForFile(suggestNotePath(path, files, currentPath)));
                token.attrSet('class', `${token.attrGet('class') ?? ''} internal-link is-missing`.trim());
              } else {
                token.attrSet('href', hrefForFile(resolved.path, fragment));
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
