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

export class GitHubError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'GitHubError';
  }
}

async function github<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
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

export async function getTree(owner: string, repo: string, branch: string, token: string): Promise<RepoTree> {
  return github<RepoTree>(`${repoPath(owner, repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token);
}

async function getBlobBytes(owner: string, repo: string, sha: string, token: string): Promise<Uint8Array> {
  const blob = await github<{ encoding: string; content: string }>(`${repoPath(owner, repo)}/git/blobs/${encodeURIComponent(sha)}`, token);
  if (blob.encoding !== 'base64') throw new Error('GitHub returned an unsupported file format.');
  const binary = atob(blob.content.replace(/\n/g, ''));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export async function getBlob(owner: string, repo: string, sha: string, token: string): Promise<string> {
  const text = decodeTextContent(await getBlobBytes(owner, repo, sha, token));
  if (text === null) throw new NotTextError();
  return text;
}

export async function getAttachment(owner: string, repo: string, sha: string, token: string, mediaType: string): Promise<Blob> {
  const bytes = await getBlobBytes(owner, repo, sha, token);
  return new Blob([new Uint8Array(bytes).buffer], { type: mediaType });
}
