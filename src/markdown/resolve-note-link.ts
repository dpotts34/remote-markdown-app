import type { NoteFile } from '../files/file-list';

export interface ResolvedNoteLink {
  path: string;
  heading?: string;
}

const indexCache = new WeakMap<NoteFile[], Map<boolean, NoteIndex>>();

interface NoteIndex {
  byPath: Map<string, NoteFile>;
  byName: Map<string, NoteFile[]>;
  bySuffix: Map<string, NoteFile[]>;
  foldersByPath: Map<string, string>;
}

export function resolveNoteLink(target: string, files: NoteFile[], currentPath: string): ResolvedNoteLink | null {
  return resolveFile(target, files, currentPath, true);
}

export function resolveAttachmentLink(target: string, files: NoteFile[], currentPath: string): ResolvedNoteLink | null {
  return resolveFile(target, files, currentPath, false);
}

function resolveFile(target: string, files: NoteFile[], currentPath: string, notesOnly: boolean): ResolvedNoteLink | null {
  const [rawPath, ...headingParts] = target.split('#');
  const heading = headingParts.length ? headingParts.join('#') : undefined;
  const query = rawPath.trim();
  if (!query) return heading && notesOnly ? { path: currentPath, heading } : null;

  const requestedPath = cleanPath(query);
  const normalized = notesOnly && !/\.md$/i.test(requestedPath) ? `${requestedPath}.md` : requestedPath;
  const index = indexFor(files, notesOnly);

  if (query.startsWith('./') || query.startsWith('../')) {
    const resolvedPath = normalizePath(`${folderOf(currentPath)}/${normalized}`).toLocaleLowerCase();
    const direct = index.byPath.get(resolvedPath);
    return direct ? { path: direct.path, heading } : null;
  }

  if (requestedPath.includes('/')) {
    const folders = folderOf(currentPath).split('/').filter(Boolean);
    for (let length = folders.length; length >= 0; length--) {
      const candidate = normalizePath(`${folders.slice(0, length).join('/')}/${normalized}`).toLocaleLowerCase();
      const direct = index.byPath.get(candidate);
      if (direct) return { path: direct.path, heading };
    }
    const matches = index.bySuffix.get(normalized.toLocaleLowerCase());
    if (!matches?.length) return null;
    const nearest = [...matches].sort((left, right) => comparePaths(left.path, right.path, folders))[0];
    return { path: nearest.path, heading };
  }

  const name = normalized.slice(normalized.lastIndexOf('/') + 1).replace(notesOnly ? /\.md$/i : /$^/, '').toLocaleLowerCase();
  const matches = index.byName.get(name);
  if (!matches?.length) return null;
  const nearest = [...matches].sort((left, right) => comparePaths(left.path, right.path, folderOf(currentPath).split('/').filter(Boolean)))[0];
  return { path: nearest.path, heading };
}

/** The path a missing note should be created at, near the note that links to it. */
export function suggestNotePath(target: string, files: NoteFile[], currentPath: string): string {
  const query = target.split('#', 1)[0].trim();
  if (!query) return currentPath;
  const requestedPath = cleanPath(query);
  const notePath = /\.md$/i.test(requestedPath) ? requestedPath : `${requestedPath}.md`;
  const currentFolder = folderOf(currentPath);
  const slash = notePath.indexOf('/');
  if (slash >= 0 && !query.startsWith('./') && !query.startsWith('../')) {
    const { foldersByPath } = indexFor(files, true);
    const parents = currentFolder.split('/').filter(Boolean);
    for (let length = parents.length; length >= 0; length--) {
      const existing = foldersByPath.get([...parents.slice(0, length), notePath.slice(0, slash)].join('/').toLocaleLowerCase());
      if (existing) return normalizePath(`${existing}${notePath.slice(slash)}`);
    }
  }
  return normalizePath(`${currentFolder}/${notePath}`);
}

function cleanPath(query: string): string {
  let path: string;
  try { path = decodeURIComponent(query); } catch { path = query; }
  return path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
}

function indexFor(files: NoteFile[], notesOnly: boolean): NoteIndex {
  let kinds = indexCache.get(files);
  if (!kinds) {
    kinds = new Map();
    indexCache.set(files, kinds);
  }
  const cached = kinds.get(notesOnly);
  if (cached) return cached;
  const index: NoteIndex = { byPath: new Map(), byName: new Map(), bySuffix: new Map(), foldersByPath: new Map() };
  for (const file of files) {
    if (file.type === 'tree') index.foldersByPath.set(file.path.toLocaleLowerCase(), file.path);
    if (file.type !== 'blob' || (notesOnly && !file.path.toLowerCase().endsWith('.md'))) continue;
    const lowerPath = file.path.toLocaleLowerCase();
    index.byPath.set(lowerPath, file);
    const name = file.path.slice(file.path.lastIndexOf('/') + 1).replace(notesOnly ? /\.md$/i : /$^/, '').toLocaleLowerCase();
    append(index.byName, name, file);
    const parts = lowerPath.split('/');
    for (let start = 0; start < parts.length; start++) append(index.bySuffix, parts.slice(start).join('/'), file);
  }
  kinds.set(notesOnly, index);
  return index;
}

function append(map: Map<string, NoteFile[]>, key: string, file: NoteFile): void {
  const matches = map.get(key);
  if (matches) matches.push(file);
  else map.set(key, [file]);
}

function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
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
    return { sameFolder: folder.length === currentFolder.length && shared === currentFolder.length, shared, length: parts.length };
  };
  const a = score(left), b = score(right);
  return Number(b.sameFolder) - Number(a.sameFolder) || b.shared - a.shared || a.length - b.length || left.localeCompare(right);
}

export function noteRoute(path: string, heading?: string): string {
  return `#/note/${encodeURIComponent(path)}${heading ? `#${encodeURIComponent(heading)}` : ''}`;
}
