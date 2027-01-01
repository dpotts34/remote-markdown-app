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

export type FailureKind = 'unauthorized' | 'forbidden' | 'not-found' | 'hourly-limit' | 'short-limit' | 'server' | 'offline' | 'timeout' | 'other';

export class GitHubError extends Error {
  constructor(readonly status: number, message: string, readonly kind: FailureKind = classifyStatus(status, message)) {
    super(message);
    this.name = 'GitHubError';
  }
}

function classifyStatus(status: number, message: string): FailureKind {
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'not-found';
  if ((status === 403 || status === 429) && /secondary rate limit|abuse detection|rate limit/i.test(message)) return 'short-limit';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'short-limit';
  if (status >= 500) return 'server';
  return 'other';
}

let blockedUntil = 0;
let blockedKind: FailureKind = 'hourly-limit';
let rateLimitMessage = '';
const activeControllers = new Set<AbortController>();
let offlineDetected = false;
export function retryMessage(): string { return rateLimitMessage; }

export function abortPendingRequests(): void {
  for (const controller of activeControllers) controller.abort();
  activeControllers.clear();
}

function throwIfRateLimited(): void {
  if (blockedUntil > Date.now()) throw new GitHubError(403, '', blockedKind);
  blockedUntil = 0;
  rateLimitMessage = '';
}

interface ConditionalResult<T> {
  data: T | null;
  etag: string | null;
  unchanged: boolean;
}

async function github<T>(path: string, token: string, method?: string, body?: unknown): Promise<T>;
async function github<T>(path: string, token: string, method: string, body: unknown, conditionalHeaders: Record<string, string>): Promise<ConditionalResult<T>>;
async function github<T>(path: string, token: string, method = 'GET', body?: unknown, conditionalHeaders?: Record<string, string>): Promise<T | ConditionalResult<T>> {
  throwIfRateLimited();
  const controller = new AbortController();
  activeControllers.add(controller);
  const timeout = setTimeout(() => controller.abort(), method === 'PUT' ? 60_000 : 20_000);
  // WebKit doesn't always reject a fetch it has been told to abort, so never wait on that alone.
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new Error('Request aborted.')), { once: true });
  });
  let response: Response;
  try {
    response = await Promise.race([aborted, fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...conditionalHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })]);
  } catch {
    clearTimeout(timeout);
    activeControllers.delete(controller);
    const kind = controller.signal.aborted ? 'timeout' : 'offline';
    if (kind === 'offline' && (method !== 'PUT' || !navigator.onLine)) {
      offlineDetected = true;
      window.dispatchEvent(new Event('remote-markdown-offline'));
    }
    throw new GitHubError(0, '', kind);
  }
  if (conditionalHeaders && response.status === 304) {
    clearTimeout(timeout);
    activeControllers.delete(controller);
    return { data: null, etag: response.headers.get('ETag'), unchanged: true };
  }
  let data: unknown;
  try {
    data = await Promise.race([aborted, response.json()]);
  } catch {
    if (controller.signal.aborted) throw new GitHubError(0, '', 'timeout');
  } finally {
    clearTimeout(timeout);
    activeControllers.delete(controller);
  }
  if (!response.ok) {
    const message = (data as { message?: string } | undefined)?.message ?? '';
    const remaining = response.headers.get('x-ratelimit-remaining');
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
    const retryAfterHeader = response.headers.get('retry-after');
    const retryAfterSeconds = Number(retryAfterHeader);
    const retryAfter = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? retryAfterSeconds * 1000
      : retryAfterHeader ? Date.parse(retryAfterHeader) - Date.now() : 0;
    let kind = classifyStatus(response.status, message);
    if ((response.status === 403 || response.status === 429) && remaining === '0' && Number.isFinite(reset) && reset > Date.now()) {
      kind = 'hourly-limit';
      blockedKind = kind;
      blockedUntil = Math.max(blockedUntil, reset);
    } else if ((response.status === 403 || response.status === 429) && retryAfter > 0) {
      kind = 'short-limit';
      blockedKind = kind;
      blockedUntil = Math.max(blockedUntil, Date.now() + retryAfter);
    } else if ((response.status === 403 || response.status === 429) && /secondary rate limit|abuse detection/i.test(message)) {
      kind = 'short-limit';
      blockedKind = kind;
      blockedUntil = Math.max(blockedUntil, Date.now() + 60_000);
    }
    if (blockedUntil > Date.now()) rateLimitMessage = `GitHub is limiting requests. Try again at ${new Date(blockedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
    const error = new GitHubError(response.status, message, kind);
    if (kind === 'unauthorized') window.dispatchEvent(new Event('remote-markdown-unauthorized'));
    throw error;
  }
  if (offlineDetected) {
    offlineDetected = false;
    window.dispatchEvent(new Event('remote-markdown-online'));
  }
  return conditionalHeaders
    ? { data: data as T, etag: response.headers.get('ETag'), unchanged: false }
    : data as T;
}

function repoPath(repo: string): string {
  return `/repos/${repo.split('/').map(encodeURIComponent).join('/')}`;
}

export async function getRepository(repo: string, token: string): Promise<RepoInfo> {
  return github<RepoInfo>(repoPath(repo), token);
}

export async function getTree(repo: string, treeSha: string, token: string): Promise<RepoTree> {
  return github<RepoTree>(`${repoPath(repo)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`, token);
}

export async function getBranchHead(repo: string, branch: string, token: string, etag?: string): Promise<{ sha: string; etag: string | null; unchanged: boolean }> {
  const refPath = `${repoPath(repo)}/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`;
  const result = await github<{ object: { sha: string } }>(refPath, token, 'GET', undefined, etag ? { 'If-None-Match': etag } : {});
  return result.unchanged
    ? { sha: '', etag: result.etag ?? etag ?? null, unchanged: true }
    : { sha: result.data!.object.sha, etag: result.etag, unchanged: false };
}

const DATES_PER_REQUEST = 50;

/** When each path last changed on the branch. GitHub's file list has no dates, and only its GraphQL API answers for many files at once. */
export async function getLastCommitDates(repo: string, branch: string, paths: string[], token: string): Promise<string[]> {
  const [owner, name] = repo.split('/');
  const requests: Array<Promise<string[]>> = [];
  for (let start = 0; start < paths.length; start += DATES_PER_REQUEST) {
    const batch = paths.slice(start, start + DATES_PER_REQUEST);
    const query = `query($owner:String!,$name:String!,$branch:String!,${batch.map((_, index) => `$p${index}:String!`).join()}){repository(owner:$owner,name:$name){ref(qualifiedName:$branch){target{... on Commit{${
      batch.map((_, index) => `p${index}:history(first:1,path:$p${index}){nodes{committedDate}}`).join(' ')}}}}}}`;
    const variables = { owner, name, branch: `refs/heads/${branch}`, ...Object.fromEntries(batch.map((path, index) => [`p${index}`, path])) };
    requests.push(github<{ data?: { repository?: { ref?: { target: Record<string, { nodes: Array<{ committedDate: string }> }> } | null } | null } }>('/graphql', token, 'POST', { query, variables }).then(result => {
      // GraphQL reports failures in a normal reply.
      const commit = result.data?.repository?.ref?.target;
      if (!commit) throw new GitHubError(200, 'GitHub sent no dates.');
      return batch.map((_, index) => commit[`p${index}`]?.nodes[0]?.committedDate ?? '');
    }));
  }
  return (await Promise.all(requests)).flat();
}

function decodeBase64Bytes(content: string): Uint8Array {
  const binary = atob(content.replaceAll(String.fromCharCode(10), '').replaceAll(String.fromCharCode(13), ''));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

async function getBlobBytes(repo: string, sha: string, token: string): Promise<Uint8Array> {
  const blob = await github<{ encoding: string; content: string }>(`${repoPath(repo)}/git/blobs/${encodeURIComponent(sha)}`, token);
  if (blob.encoding !== 'base64') throw new Error('GitHub returned an unsupported file format.');
  return decodeBase64Bytes(blob.content);
}

export async function getTextBySha(repo: string, sha: string, token: string): Promise<string> {
  const text = decodeTextContent(await getBlobBytes(repo, sha, token));
  if (text === null) throw new NotTextError();
  return text;
}

export async function getAttachment(repo: string, sha: string, token: string, mediaType: string): Promise<Blob> {
  const bytes = await getBlobBytes(repo, sha, token);
  return new Blob([new Uint8Array(bytes).buffer], { type: mediaType });
}

export interface SavedContent {
  content: { path: string; sha: string };
  commit?: { sha: string; parents?: Array<{ sha: string }> };
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function contentPath(repo: string, path: string): string {
  return `${repoPath(repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function getFile(repo: string, path: string, token: string): Promise<{ text: string; sha: string }> {
  const file = await github<{ content: string; encoding: string; sha: string }>(contentPath(repo, path), token);
  if (file.encoding !== 'base64') throw new Error('GitHub returned an unsupported file format.');
  const text = decodeTextContent(decodeBase64Bytes(file.content));
  if (text === null) throw new NotTextError();
  return { text, sha: file.sha };
}

export async function putFile(repo: string, path: string, token: string, sha: string | null, text: string): Promise<SavedContent> {
  return github<SavedContent>(contentPath(repo, path), token, 'PUT', {
    message: `${sha === null ? 'Create' : 'Update'} ${path.slice(path.lastIndexOf('/') + 1)}`,
    content: encodeBase64(text),
    ...(sha === null ? {} : { sha }),
  });
}
