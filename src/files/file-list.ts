import { getTree, type TreeEntry } from '../github/api';

export interface NoteFile {
  path: string;
  name: string;
  sha: string;
  type: 'blob' | 'tree';
}

export async function loadFileList(owner: string, repo: string, branch: string, token: string): Promise<NoteFile[]> {
  const result = await getTree(owner, repo, branch, token);
  if (result.truncated) throw new Error('GitHub could not return the complete file list.');
  return result.tree
    .filter((entry: TreeEntry) => !entry.path.split('/').some(part => part.startsWith('.')))
    .filter(entry => entry.type === 'tree' || (entry.type === 'blob' && entry.path.toLowerCase().endsWith('.md')))
    .map(entry => ({
      ...entry,
      name: entry.path.slice(entry.path.lastIndexOf('/') + 1).replace(/\.md$/i, ''),
    }));
}

export function childrenOf(files: NoteFile[], folder: string): NoteFile[] {
  const prefix = folder ? `${folder}/` : '';
  const children = new Map<string, NoteFile>();
  for (const file of files) {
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
