import type MarkdownIt from 'markdown-it';
import type { NoteFile } from '../files/file-list';
import { noteRoute, resolveAttachmentLink, resolveNoteLink } from './resolve-note-link';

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
    const context = state.env as { files?: NoteFile[]; currentPath?: string };
    const [targetPath, ...fragment] = target.split('#');
    const resolved = context.files && context.currentPath ? resolveNoteLink(target, context.files, context.currentPath) : null;
    if (!silent && (resolved || /\.md$/i.test(targetPath))) {
      const heading = fragment.length ? fragment.join('#') : '';
      const path = resolved?.path ?? targetPath;
      const token = state.push('html_inline', '', 0);
      token.content = `<div class="embedded-note-placeholder" data-embed-path="${escapeAttribute(path)}" data-embed-heading="${escapeAttribute(heading)}" data-embed-title="${escapeAttribute(path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''))}"><a href="${noteRoute(path, heading)}">${escapeText(path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''))}</a><p>Opening embedded note…</p></div>`;
    } else if (!silent && /\.pdf$/i.test(targetPath)) {
      const isPdf = true;
      const attachment = context.files && context.currentPath ? resolveAttachmentLink(targetPath, context.files, context.currentPath) : null;
      const link = state.push('link_open', 'a', 1);
      const page = isPdf && fragment.length && /^page=\d+$/i.test(fragment.join('#')) ? `?${fragment.join('#')}` : '';
      link.attrSet('href', attachment ? `#/${isPdf ? 'pdf' : 'image'}/${encodeURIComponent(attachment.path)}${page}` : `#/${isPdf ? 'pdf' : 'image'}/${encodeURIComponent(targetPath)}${page}`);
      link.attrSet('class', attachment ? 'internal-link' : 'internal-link is-missing');
      state.push('text', '', 0).content = target;
      state.push('link_close', 'a', -1);
    } else if (!silent && !/\.[^/]+$/.test(targetPath)) {
      state.push('text', '', 0).content = `![[${target}]]`;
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

function escapeAttribute(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function escapeText(value: string): string {
  return escapeAttribute(value);
}
