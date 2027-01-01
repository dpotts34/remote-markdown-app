import type { NoteFile } from '../files/file-list';

export interface ResolvedNoteLink {
  path: string;
  heading?: string;
}

export function resolveNoteLink(target: string, files: NoteFile[], currentPath: string): ResolvedNoteLink | null {
  const [rawPath, ...headingParts] = target.split('#');
  const heading = headingParts.length ? headingParts.join('#') : undefined;
  const query = rawPath.trim();
  const candidates = files.filter(file => file.type === 'blob' && file.path.toLowerCase().endsWith('.md'));
  if (!query) return heading ? { path: currentPath, heading } : null;

  let requestedPath: string;
  try { requestedPath = decodeURIComponent(query); } catch { requestedPath = query; }
  requestedPath = requestedPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const hasExtension = /\.md$/i.test(requestedPath);
  const normalized = hasExtension ? requestedPath : `${requestedPath}.md`;
  const direct = candidates.find(file => file.path.toLocaleLowerCase() === normalized.toLocaleLowerCase());
  if (direct) return { path: direct.path, heading };
  if (requestedPath.includes('/')) {
    const relative = normalizePath(`${currentPath.slice(0, currentPath.lastIndexOf('/') + 1)}${normalized}`).toLocaleLowerCase();
    const byRelative = candidates.find(file => file.path.toLocaleLowerCase() === relative);
    return byRelative ? { path: byRelative.path, heading } : null;
  }

  const wantedName = requestedPath.replace(/\.md$/i, '').toLocaleLowerCase();
  const byName = candidates.filter(file => file.path.slice(file.path.lastIndexOf('/') + 1).replace(/\.md$/i, '').toLocaleLowerCase() === wantedName);
  if (!byName.length) return null;
  const currentFolder = currentPath.split('/').slice(0, -1);
  byName.sort((left, right) => comparePaths(left.path, right.path, currentFolder));
  return { path: byName[0].path, heading };
}

function normalizePath(path: string): string {
  const result: string[] = [];
  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') result.pop();
    else result.push(segment);
  }
  return result.join('/');
}

function comparePaths(left: string, right: string, currentFolder: string[]): number {
  const score = (path: string) => {
    const parts = path.split('/');
    const folder = parts.slice(0, -1);
    let shared = 0;
    while (shared < folder.length && shared < currentFolder.length && folder[shared].toLocaleLowerCase() === currentFolder[shared].toLocaleLowerCase()) shared++;
    return { sameFolder: shared === folder.length && shared === currentFolder.length, shared, length: parts.length };
  };
  const a = score(left), b = score(right);
  return Number(b.sameFolder) - Number(a.sameFolder) || b.shared - a.shared || a.length - b.length || left.localeCompare(right);
}

export function noteRoute(path: string, heading?: string): string {
  return `#/note/${encodeURIComponent(path)}${heading ? `#${encodeURIComponent(heading)}` : ''}`;
}
