import { isImage, isPdf } from './file-kind';
import { titleOf } from './paths';
import { getBranchHead, getTree, type TreeEntry } from '../github/api';

export interface RepoEntry extends TreeEntry {
  name: string;
}

export interface LoadedFileList {
  files: RepoEntry[];
  truncated: boolean;
  commitSha: string;
  etag: string | null;
}

export async function loadFileList(repo: string, branch: string, token: string): Promise<LoadedFileList> {
  const ref = await getBranchHead(repo, branch, token);
  const loaded = await loadFileListAtCommit(repo, ref.sha, token);
  return { ...loaded, etag: ref.etag };
}

export async function loadFileListAtCommit(repo: string, commitSha: string, token: string): Promise<LoadedFileList> {
  const result = await getTree(repo, commitSha, token);
  return {
    commitSha,
    etag: null,
    truncated: result.truncated,
    files: result.tree.map(entry => ({
      ...entry,
      name: titleOf(entry.path),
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
  return !isImage(path) && !isPdf(path) && !/\.(?:zip|7z|rar|gz|bz2|xz|tar|mp3|wav|flac|ogg|m4a|mp4|m4v|mov|avi|mkv|webm|woff2?|ttf|otf|eot|wasm|exe|dll|so|dylib|class|jar|psd|sqlite|db|docx|xlsx|pptx|pages)$/i.test(path);
}

export function childrenOf(files: RepoEntry[], folder: string, showHidden = false): RepoEntry[] {
  const prefix = folder ? `${folder}/` : '';
  const children = new Map<string, RepoEntry>();
  for (const file of files) {
    if (!showHidden && isHidden(file.path)) continue;
    if (file.type !== 'tree' && (file.type !== 'blob' || !(isTextFile(file.path) || isImage(file.path) || isPdf(file.path)))) continue;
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
