import type MarkdownIt from 'markdown-it';
import { isImage, isPdf } from '../files/file-kind';
import { hrefForFile } from '../routes/router';
import { resolveAttachmentLink, resolveNoteLink, suggestNotePath } from './resolve-note-link';
import type { RepoEntry } from '../files/file-list';

export function wikilinks(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== '[[') return false;
    const end = state.src.indexOf(']]', start + 2);
    if (end < 0 || silent) return false;
    const raw = state.src.slice(start + 2, end);
    const split = raw.search(/(?<!\\)\|/);
    const target = (split < 0 ? raw : raw.slice(0, split)).replace(/\\\|/g, '|').trim();
    const defaultLabel = target.startsWith('#') ? target.slice(1) : target.split('#', 1)[0];
    const label = split < 0 ? defaultLabel : raw.slice(split + 1).replace(/\\\|/g, '|').trim();
    const context = state.env as { files?: RepoEntry[]; currentPath?: string };
    const [requestedPath, ...fragmentParts] = target.split('#');
    const fragment = fragmentParts.length ? fragmentParts.join('#') : undefined;
    const attachment = isPdf(requestedPath) || isImage(requestedPath);
    const resolved = context.files && context.currentPath
      ? attachment ? resolveAttachmentLink(requestedPath, context.files, context.currentPath) : resolveNoteLink(target, context.files, context.currentPath)
      : null;
    const open = state.push('link_open', 'a', 1);
    const missingPath = !attachment && context.files && context.currentPath ? suggestNotePath(target, context.files, context.currentPath) : requestedPath;
    open.attrSet('href', resolved ? hrefForFile(resolved.path, attachment ? fragment : resolved.heading) : hrefForFile(missingPath));
    open.attrSet('class', resolved ? 'internal-link' : 'internal-link is-missing');
    state.push('text', '', 0).content = label;
    state.push('link_close', 'a', -1);
    state.pos = end + 2;
    return true;
  });
}
