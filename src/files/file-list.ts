import { getTree, type TreeEntry } from '../github/api';

export interface NoteFile extends TreeEntry {
  name: string;
}

export interface LoadedFileList {
  files: NoteFile[];
  truncated: boolean;
}

export async function loadFileList(owner: string, repo: string, branch: string, token: string): Promise<LoadedFileList> {
  const result = await getTree(owner, repo, branch, token);
  return {
    truncated: result.truncated,
    files: result.tree.map(entry => ({
      ...entry,
      name: entry.path.slice(entry.path.lastIndexOf('/') + 1).replace(/\.md$/i, ''),
    })),
  };
}

export function isHidden(path: string): boolean {
  let segmentStart = 0;
  for (let index = 0; index <= path.length; index += 1) {
    if (index === path.length || path[index] === '/') {
      if (path[segmentStart] === '.') return true;
      segmentStart = index + 1;
    }
  }
  return false;
}

export function isTextFile(path: string): boolean {
  return /\.(?:md|txt|text|json|jsonc|ya?ml|csv|tsv|log|xml|html?|css|js|mjs|cjs|sh|toml|ini|conf|properties|sql|svg|canvas)$/i.test(path);
}

export function childrenOf(files: NoteFile[], folder: string, showHidden = false): NoteFile[] {
  const prefix = folder ? `${folder}/` : '';
  const children = new Map<string, NoteFile>();
  for (const file of files) {
    if (!showHidden && isHidden(file.path)) continue;
    if (file.type !== 'tree' && (file.type !== 'blob' || !(file.path.toLowerCase().endsWith('.md') || isTextFile(file.path)))) continue;
    if (!file.path.startsWith(prefix)) continue;
    const remainder = file.path.slice(prefix.length);
    if (!remainder) continue;
    const slash = remainder.indexOf('/');
    if (slash < 0) {
      children.set(file.path, file);
    } else {
      const path = prefix + remainder.slice(0, slash);
      children.set(path, { path, name: remainder.slice(0, slash), sha: '', type: 'tree' });
    }
  }
  return [...children.values()].sort((a, b) => Number(b.type === 'tree') - Number(a.type === 'tree') || a.name.localeCompare(b.name));
}
