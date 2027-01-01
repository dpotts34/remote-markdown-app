import { getTree, type TreeEntry } from '../github/api';

export interface NoteFile extends TreeEntry {
  name: string;
}

export async function loadFileList(owner: string, repo: string, branch: string, token: string): Promise<NoteFile[]> {
  const result = await getTree(owner, repo, branch, token);
  if (result.truncated) throw new Error('GitHub could not return the complete file list.');
  return result.tree.map(entry => ({
    ...entry,
    name: entry.path.slice(entry.path.lastIndexOf('/') + 1).replace(/\.md$/i, ''),
  }));
}

export function childrenOf(files: NoteFile[], folder: string): NoteFile[] {
  const prefix = folder ? `${folder}/` : '';
  const children = new Map<string, NoteFile>();
  for (const file of files) {
    if (file.path.split('/').some(part => part.startsWith('.'))) continue;
    if (file.type !== 'tree' && (file.type !== 'blob' || ! /\.(?:md|markdown|txt|text|rst|csv|tsv|json|ya?ml|toml|ini|cfg|conf|properties|log|xml|html?|css|js|ts|sh|py|sql)$/i.test(file.path))) continue;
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
