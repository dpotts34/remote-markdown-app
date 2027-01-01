import { decodeTextContent, NotTextError } from '../files/text-content';

export interface RepoInfo {
  default_branch: string;
}

export interface TreeEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
  mode?: string;
  url?: string;
}

export interface RepoTree {
  tree: TreeEntry[];
  truncated: boolean;
}
export interface CommitInfo {
  sha: string;
  tree: { sha: string };
  parents: Array<{ sha: string }>;
}



export class GitHubError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'GitHubError';
  }
}

async function github<T>(path: string, token: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) {
    let message = '';
    try {
      const body = await response.json() as { message?: string };
      message = body.message ?? '';
    } catch {
      // Keep the user-facing error independent of response formatting.
    }
    throw new GitHubError(response.status, message);
  }
  return await response.json() as T;
}

function repoPath(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

export async function getRepository(owner: string, repo: string, token: string): Promise<RepoInfo> {
  return github<RepoInfo>(repoPath(owner, repo), token);
}

export async function getTree(owner: string, repo: string, treeSha: string, token: string): Promise<RepoTree> {
  return github<RepoTree>(`${repoPath(owner, repo)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`, token);
}

export async function getCommit(owner: string, repo: string, sha: string, token: string): Promise<CommitInfo> {
  return github<CommitInfo>(`${repoPath(owner, repo)}/git/commits/${encodeURIComponent(sha)}`, token);
}

export async function getBranchHead(owner: string, repo: string, branch: string, token: string, etag?: string): Promise<{ sha: string; etag: string | null; unchanged: boolean }> {
  const response = await fetch(`https://api.github.com${repoPath(owner, repo)}/git/ref/heads/${encodeURIComponent(branch)}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(etag ? { 'If-None-Match': etag } : {}),
    },
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (response.status === 304) return { sha: '', etag: response.headers.get('ETag') ?? etag ?? null, unchanged: true };
  if (!response.ok) throw new GitHubError(response.status, '');
  const ref = await response.json() as { object: { sha: string } };
  return { sha: ref.object.sha, etag: response.headers.get('ETag'), unchanged: false };
}

function decodeBase64Bytes(content: string): Uint8Array {
  const binary = atob(content.replaceAll(String.fromCharCode(10), '').replaceAll(String.fromCharCode(13), ''));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export async function getBlob(owner: string, repo: string, sha: string, token: string): Promise<string> {
  const blob = await github<{ encoding: string; content: string }>(`${repoPath(owner, repo)}/git/blobs/${encodeURIComponent(sha)}`, token);
  if (blob.encoding !== 'base64') throw new Error('GitHub returned an unsupported file format.');
  const text = decodeTextContent(decodeBase64Bytes(blob.content));
  if (text === null) throw new NotTextError();
  return text;
}

export interface SavedContent {
  content: { path: string; sha: string };
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function contentPath(owner: string, repo: string, path: string): string {
  return `${repoPath(owner, repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function getFile(owner: string, repo: string, path: string, token: string): Promise<{ text: string; sha: string }> {
  const file = await github<{ content: string; encoding: string; sha: string }>(contentPath(owner, repo, path), token);
  if (file.encoding !== 'base64') throw new Error('GitHub returned an unsupported file format.');
  const text = decodeTextContent(decodeBase64Bytes(file.content));
  if (text === null) throw new NotTextError();
  return { text, sha: file.sha };
}

export async function putFile(owner: string, repo: string, path: string, token: string, sha: string, text: string): Promise<SavedContent> {
  return github<SavedContent>(contentPath(owner, repo, path), token, 'PUT', {
    message: `Update ${path.slice(path.lastIndexOf('/') + 1)}`,
    content: encodeBase64(text),
    sha,
  });
}
