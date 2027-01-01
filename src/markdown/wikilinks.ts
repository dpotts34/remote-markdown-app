import type MarkdownIt from 'markdown-it';
import { noteRoute, resolveAttachmentLink, resolveNoteLink, suggestNotePath } from './resolve-note-link';
import type { NoteFile } from '../files/file-list';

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
    const context = state.env as { files?: NoteFile[]; currentPath?: string };
    const [requestedPath, ...fragmentParts] = target.split('#');
    const fragment = fragmentParts.length ? fragmentParts.join('#') : undefined;
    const isPdf = /\.pdf$/i.test(requestedPath);
    const isImage = /\.(?:png|jpe?g|gif|webp|bmp|ico|svg|avif|heic)$/i.test(requestedPath);
    const attachment = isPdf || isImage;
    const resolved = context.files && context.currentPath
      ? attachment ? resolveAttachmentLink(requestedPath, context.files, context.currentPath) : resolveNoteLink(target, context.files, context.currentPath)
      : null;
    const open = state.push('link_open', 'a', 1);
    if (attachment) {
      const route = `#/${isPdf ? 'pdf' : 'image'}/${encodeURIComponent(resolved?.path ?? requestedPath)}${isPdf && fragment && /^page=\d+$/i.test(fragment) ? `?${fragment}` : ''}`;
      open.attrSet('href', route);
    } else if (resolved) open.attrSet('href', noteRoute(resolved.path, resolved.heading));
    else open.attrSet('href', noteRoute(context.files && context.currentPath ? suggestNotePath(target, context.files, context.currentPath) : target));
    open.attrSet('class', resolved ? 'internal-link' : 'internal-link is-missing');
    state.push('text', '', 0).content = label;
    state.push('link_close', 'a', -1);
    state.pos = end + 2;
    return true;
  });
}
