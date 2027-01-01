import { createHash } from 'node:crypto';

import type { Page, Route } from '@playwright/test';

export const FIXTURE_TOKEN = 'fixture-token';
export const DEFAULT_REPO = 'demo/notes';
export const DEFAULT_FILES = new Map<string, string>([
  ['Folder/Read me.md', '# A readable note\n\n| Item | Value |\n| --- | --- |\n| Made up | Safe |\n\n- [x] finished\n- second item\n\n> a note quote\n\n`inline code`\n\n```txt\nsample code\n```\n\n[Web link](https://example.org)\n\n<script>window.pwned = true</script><img src=x onerror="window.pwned = true">\n\n[Dangerous link](javascript:alert(1))'],
  ['Folder/Nested/Child.md', '# Child'],
  ['.hidden/Secret.md', '# Hidden note'],
  ['.hidden.md', '# Hidden file'],
  ['Attachments/README.txt', '# Plain text attachment'],
  ['Symbols/Crème #100%?.md', '# Special characters'],
]);

const ALLOWED_CUSTOM_HEADERS = new Set([
  'authorization', 'content-type', 'if-match', 'if-modified-since', 'if-none-match',
  'if-unmodified-since', 'accept-encoding', 'x-github-otp', 'x-requested-with',
  'user-agent', 'graphql-features', 'x-github-api-version',
]);
function sha1(type: 'blob' | 'tree' | 'commit', body: Buffer | string): string {
  const content = Buffer.isBuffer(body) ? body : Buffer.from(body);
  return createHash('sha1').update(`${type} ${content.byteLength}\0`).update(content).digest('hex');
}

type BlobContent = string | Uint8Array;

function blobBytes(content: BlobContent): Buffer {
  return typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
}
function base64Lines(bytes: Buffer): string {
  const encoded = bytes.toString('base64');
  return encoded.match(/.{1,60}/g)?.join(String.fromCharCode(10)) ?? '';
}

interface Node {
  dirs: Map<string, Node>;
  blobs: Map<string, { path: string; content: BlobContent; sha: string }>;
  sha?: string;
}

function makeNode(): Node {
  return { dirs: new Map(), blobs: new Map() };
}

function treeFor(notes: Map<string, BlobContent>): { root: Node; entries: Array<Record<string, unknown>>; commitSha: string } {
  const root = makeNode();
  for (const [path, content] of notes) {
    const parts = path.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let child = node.dirs.get(part);
      if (!child) {
        child = makeNode();
        node.dirs.set(part, child);
      }
      node = child;
    }
    const name = parts.at(-1)!;
    node.blobs.set(name, { path, content, sha: sha1('blob', blobBytes(content)) });
  }

  const flattened: Array<Record<string, unknown>> = [];
  function hashTree(node: Node, prefix: string): string {
    const objects: Array<{ name: string; mode: string; sha: string; isDir: boolean }> = [];
    for (const [name, child] of node.dirs) {
      const sha = hashTree(child, prefix ? `${prefix}/${name}` : name);
      objects.push({ name, mode: '40000', sha, isDir: true });
    }
    for (const [name, blob] of node.blobs) {
      objects.push({ name, mode: '100644', sha: blob.sha, isDir: false });
      flattened.push({ path: blob.path, type: 'blob', mode: '100644', sha: blob.sha, size: blobBytes(blob.content).byteLength });
    }
    objects.sort((left, right) => {
      const a = left.isDir ? `${left.name}/` : left.name;
      const b = right.isDir ? `${right.name}/` : right.name;
      return Buffer.compare(Buffer.from(a), Buffer.from(b));
    });
    const bytes = Buffer.concat(objects.map(object => Buffer.concat([
      Buffer.from(`${object.mode} ${object.name}\0`), Buffer.from(object.sha, 'hex'),
    ])));
    const treeSha = sha1('tree', bytes);
    node.sha = treeSha;
    if (prefix) flattened.push({ path: prefix, type: 'tree', mode: '040000', sha: treeSha });
    return treeSha;
  }

  const treeSha = hashTree(root, '');
  flattened.sort((left, right) => String(left.path).localeCompare(String(right.path)));
  const commit = `tree ${treeSha}\nauthor Fixture <fixture@example.invalid> 0 +0000\ncommitter Fixture <fixture@example.invalid> 0 +0000\n\nFixture commit\n`;
  return { root, entries: flattened, commitSha: sha1('commit', commit) };
}

interface Options {
  repo?: string;
  token?: string;
  files?: Map<string, BlobContent>;
  truncated?: boolean;
}

export class StandInGitHub {
  readonly repo: string;
  readonly token: string;
  readonly files: Map<string, BlobContent>;
  /** When files were last committed. Others get an old date. */
  readonly editedAt = new Map<string, string>();
  lastFailure = '';
  readonly requests: Array<{ method: string; path: string; headers: Record<string, string>; status: number }> = [];
  readonly commits: Array<{ path: string; message: string; content: string }> = [];
  private offline = false;
  private nextBlobDelay = 0;
  private nextSaveDelay = 0;
  private nextFileReadDelay = 0;
  private nextTreeDelay = 0;
  private nextBlobFailure: number | null = null;
  private failNextFileReadValue = false;
  private loseSaveReply = false;
  private writesDenied = false;
  private clashingSaves = 0;
  private readonly omitted = new Set<string>();
  private rejectNextSaveValue = false;
  private tokenExpired = false;
  private nextLimit: { kind: 'hourly' | 'short'; seconds: number } | null = null;
  private neverReplyAfterSave = false;
  private nextDatesFailure = false;
  private readonly truncated: boolean;

  constructor(options: Options = {}) {
    this.repo = options.repo ?? DEFAULT_REPO;
    this.token = options.token ?? FIXTURE_TOKEN;
    this.files = new Map(options.files ?? DEFAULT_FILES);
    this.truncated = options.truncated ?? false;
  }

  goOffline(): void {
    this.offline = true;
  }

  goOnline(): void {
    this.offline = false;
  }
  headCommitSha(): string {
    return treeFor(this.files).commitSha;
  }

  /** Leaves a file out of the list, as GitHub does when a repository is too large. */
  omitFromList(path: string): void {
    this.omitted.add(path);
  }

  changeFromElsewhere(path: string, content: string): void {
    this.files.set(path, content);
  }

  delayNextBlob(milliseconds: number): void {
    this.nextBlobDelay = milliseconds;
  }
  failNextBlobRead(status = 500): void {
    this.nextBlobFailure = status;
  }

  delayNextSave(milliseconds: number): void {
    this.nextSaveDelay = milliseconds;
  }

  delayNextFileRead(milliseconds: number): void {
    this.nextFileReadDelay = milliseconds;
  }
  delayNextTree(milliseconds: number): void {
    this.nextTreeDelay = milliseconds;
  }

  failNextFileRead(): void {
    this.failNextFileReadValue = true;
  }

  loseNextSaveReply(): void {
    this.loseSaveReply = true;
  }

  expireToken(): void {
    this.tokenExpired = true;
  }

  restoreToken(): void {
    this.tokenExpired = false;
  }

  limitNextRequest(kind: 'hourly' | 'short', seconds: number): void {
    this.nextLimit = { kind, seconds };
  }

  neverReplyToNextSave(): void {
    this.neverReplyAfterSave = true;
  }

  failNextDates(): void {
    this.nextDatesFailure = true;
  }

  denyWrites(): void {
    this.writesDenied = true;
  }

  allowWrites(): void {
    this.writesDenied = false;
  }

  /** Answers 409 as if another file was committed at the same moment. */
  clashNextSaves(count: number): void {
    this.clashingSaves = count;
  }

  rejectNextSave(): void {
    this.rejectNextSaveValue = true;
  }

  async install(page: Page): Promise<void> {
    await page.addInitScript(({ allowedHeaders }) => {
      const allowed = new Set(allowedHeaders);
      const originalFetch = window.fetch.bind(window);
      function isCorsSafelisted(name: string, value: string): boolean {
        if (name === 'accept') {
          for (const character of value) {
            const code = character.charCodeAt(0);
            if ((code < 0x20 && code !== 0x09) || code === 0x7f || code >= 0x80 || '"():<>?@[\\\\]{}'.includes(character)) return false;
          }
          return true;
        }
        if (name === 'accept-language' || name === 'content-language') {
          return [...value].every(character => /[0-9A-Za-z *.,;=-]/.test(character));
        }
        if (name === 'content-type') {
          const mime = value.split(';', 1)[0].trim().toLowerCase();
          return ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'].includes(mime);
        }
        if (name === 'range') return /^bytes=[0-9]+-[0-9]*$/.test(value);
        return false;
      }
      window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        if (new URL(request.url).origin === 'https://api.github.com') {
          for (const [name, value] of request.headers) {
            const key = name.toLowerCase();
            if (!isCorsSafelisted(key, value) && !allowed.has(key)) throw new TypeError('Load failed');
          }
        }
        return originalFetch(request).then(response => {
          if (response.headers.get('X-Stand-In-Not-Modified') !== '1') return response;
          const responseHeaders = new Headers(response.headers);
          responseHeaders.delete('X-Stand-In-Not-Modified');
          return new Response(null, { status: 304, headers: responseHeaders });
        });
      }) as typeof window.fetch;
    }, { allowedHeaders: [...ALLOWED_CUSTOM_HEADERS] });
    await page.route('https://api.github.com/**', route => this.handle(route));
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const requestUrl = new URL(request.url());
    const requestRecord = { method: request.method(), path: requestUrl.pathname, headers: request.headers(), status: 0 };
    this.requests.push(requestRecord);
    if (this.offline) {
      await route.abort('failed');
      return;
    }

    const headers = request.headers();
    const fulfill = (options: Parameters<Route['fulfill']>[0] = {}) => route.fulfill({
      ...options,
      headers: {
        ...(options?.headers as Record<string, string> | undefined),
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'ETag, X-Stand-In-Not-Modified, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After',
      },
    });
    if (this.tokenExpired || headers.authorization !== `Bearer ${this.token}`) {
      this.lastFailure = 'Bad credentials';
      await fulfill({ status: 401, json: { message: this.lastFailure } });
      return;
    }

    if (this.nextLimit) {
      const limit = this.nextLimit;
      this.nextLimit = null;
      const responseHeaders: Record<string, string> = limit.kind === 'hourly'
        ? { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + limit.seconds) }
        : { 'Retry-After': String(limit.seconds) };
      this.lastFailure = limit.kind === 'hourly' ? 'API rate limit exceeded' : 'You have exceeded a secondary rate limit.';
      await fulfill({ status: limit.kind === 'hourly' ? 403 : 429, headers: responseHeaders, json: { message: this.lastFailure } });
      return;
    }

    const url = requestUrl;
    if (url.pathname === '/graphql') {
      const { query, variables } = request.postDataJSON() as { query: string; variables: Record<string, string> };
      if (this.nextDatesFailure || `${variables.owner}/${variables.name}` !== this.repo) {
        this.nextDatesFailure = false;
        await fulfill({ json: { data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a Repository.' }] } });
        return;
      }
      const target = Object.fromEntries([...query.matchAll(/(p\d+):history\(first:1,path:\$\1\)/g)].map(([, name]) => {
        const path = variables[name];
        return [name, { nodes: this.files.has(path) ? [{ committedDate: this.editedAt.get(path) ?? '2020-01-01T00:00:00Z' }] : [] }];
      }));
      await fulfill({ json: { data: { repository: { ref: { target } } } } });
      return;
    }
    const prefix = `/repos/${this.repo}`;
    if (!url.pathname.startsWith(`${prefix}/`) && url.pathname !== prefix) {
      this.lastFailure = 'Not Found';
      await fulfill({ status: 404, json: { message: this.lastFailure } });
      return;
    }

    const tree = treeFor(this.files);
    if (url.pathname === prefix && route.request().method() === 'GET') {
      await fulfill({ json: { id: 1, full_name: this.repo, default_branch: 'main', private: true } });
      return;
    }
    const treePrefix = `${prefix}/git/trees/`;
    const requestedTreeSha = url.pathname.startsWith(treePrefix) ? url.pathname.slice(treePrefix.length) : '';
    if ((requestedTreeSha === tree.root.sha || requestedTreeSha === tree.commitSha) && url.searchParams.get('recursive') === '1') {
      const delay = this.nextTreeDelay;
      this.nextTreeDelay = 0;
      if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
      await fulfill({ json: { sha: tree.root.sha, truncated: this.truncated, tree: tree.entries.filter(entry => !this.omitted.has(String(entry.path))) } });
      return;
    }
    const branchRefPrefix = `${prefix}/git/ref/heads/`;
    if (url.pathname.startsWith(branchRefPrefix)) {
      const branch = url.pathname.slice(branchRefPrefix.length).split('/').map(decodeURIComponent).join('/');
      const etag = `\"${tree.commitSha}\"`;
      if (headers['if-none-match'] === etag) {
        requestRecord.status = 304;
        await fulfill({ headers: { ETag: etag, 'X-Stand-In-Not-Modified': '1' }, body: '' });
        return;
      }
      await fulfill({ headers: { ETag: etag }, json: { ref: `refs/heads/${branch}`, object: { sha: tree.commitSha, type: 'commit' } } });
      return;
    }
    const contentsPrefix = `${prefix}/contents/`;
    if (url.pathname.startsWith(contentsPrefix)) {
      const path = decodeURIComponent(url.pathname.slice(contentsPrefix.length));
      const content = this.files.get(path);
      if (request.method() === 'GET') {
        if (this.failNextFileReadValue) {
          this.failNextFileReadValue = false;
          await route.abort('failed');
          return;
        }
        if (content === undefined) {
          this.lastFailure = 'Not Found';
          await fulfill({ status: 404, json: { message: this.lastFailure } });
          return;
        }
        const delay = this.nextFileReadDelay;
        this.nextFileReadDelay = 0;
        if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
        const bytes = blobBytes(content);
        await fulfill({ json: { name: path.slice(path.lastIndexOf('/') + 1), path, sha: sha1('blob', bytes), size: bytes.byteLength, content: base64Lines(bytes), encoding: 'base64', type: 'file' } });
        return;
      }
      if (request.method() === 'PUT') {
        if (this.clashingSaves > 0) {
          this.clashingSaves -= 1;
          this.lastFailure = 'is at a different commit';
          await fulfill({ status: 409, json: { message: this.lastFailure } });
          return;
        }
        if (this.rejectNextSaveValue) {
          this.rejectNextSaveValue = false;
          this.lastFailure = 'Validation Failed';
          await fulfill({ status: 422, json: { message: this.lastFailure, errors: [{ resource: 'Commit', code: 'custom', field: 'content', message: 'content rejected' }] } });
          return;
        }
        if (this.writesDenied) {
          this.lastFailure = 'Resource not accessible by integration';
          await fulfill({ status: 403, json: { message: this.lastFailure } });
          return;
        }
        let body: { message?: string; content?: string; sha?: string };
        try {
          body = request.postDataJSON() as typeof body;
        } catch {
          this.lastFailure = 'Invalid request.';
          await fulfill({ status: 422, json: { message: this.lastFailure, errors: [] } });
          return;
        }
        if (!body.message || body.content === undefined) {
          this.lastFailure = 'Invalid request.';
          await fulfill({ status: 422, json: { message: this.lastFailure, errors: [] } });
          return;
        }
        if (content === undefined && body.sha !== undefined) {
          this.lastFailure = 'Not Found';
          await fulfill({ status: 404, json: { message: this.lastFailure } });
          return;
        }
        if (content !== undefined && body.sha === undefined) {
          this.lastFailure = `Invalid request.\n\n"${path}" already exists`;
          await fulfill({ status: 422, json: { message: this.lastFailure, errors: [{ resource: 'Repository', code: 'already_exists', field: 'path' }] } });
          return;
        }
        const delay = this.nextSaveDelay;
        this.nextSaveDelay = 0;
        if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
        const currentContent = this.files.get(path);
        if (currentContent === undefined && body.sha !== undefined) {
          this.lastFailure = 'Not Found';
          await fulfill({ status: 404, json: { message: this.lastFailure } });
          return;
        }
        if (currentContent !== undefined && body.sha === undefined) {
          this.lastFailure = `Invalid request.\n\n"${path}" already exists`;
          await fulfill({ status: 422, json: { message: this.lastFailure, errors: [{ resource: 'Repository', code: 'already_exists', field: 'path' }] } });
          return;
        }
        if (request.failure()) return;
        const currentSha = currentContent === undefined ? undefined : sha1('blob', blobBytes(currentContent));
        if (body.sha !== undefined && body.sha !== currentSha) {
          this.lastFailure = 'sha does not match';
          await fulfill({ status: 409, json: { message: this.lastFailure } });
          return;
        }
        let saved: string;
        try {
          saved = Buffer.from(body.content, 'base64').toString('utf8');
          if (Buffer.from(saved, 'utf8').toString('base64') !== body.content) throw new Error('Invalid base64');
        } catch {
          this.lastFailure = 'Invalid request.';
          await fulfill({ status: 422, json: { message: this.lastFailure, errors: [] } });
          return;
        }
        const parentSha = tree.commitSha;
        this.files.set(path, saved);
        this.commits.push({ path, message: body.message, content: saved });
        if (this.neverReplyAfterSave) {
          this.neverReplyAfterSave = false;
          await new Promise<void>(() => {});
          return;
        }
        if (this.loseSaveReply) {
          this.loseSaveReply = false;
          await route.abort('failed');
          return;
        }
        const newSha = sha1('blob', Buffer.from(saved, 'utf8'));
        const commitSha = treeFor(this.files).commitSha;
        await fulfill({ json: { content: { name: path.slice(path.lastIndexOf('/') + 1), path, sha: newSha, size: Buffer.byteLength(saved, 'utf8'), type: 'file' }, commit: { sha: commitSha, parents: [{ sha: parentSha }], message: body.message } } });
        return;
      }
    }
    const blobPrefix = `${prefix}/git/blobs/`;
    if (url.pathname.startsWith(blobPrefix)) {
      const sha = url.pathname.slice(blobPrefix.length);
      for (const content of this.files.values()) {
        const bytes = blobBytes(content);
        const blobSha = sha1('blob', bytes);
        if (blobSha === sha) {
          const failure = this.nextBlobFailure;
          this.nextBlobFailure = null;
          if (failure !== null) {
            this.lastFailure = failure === 404 ? 'Not Found' : 'Service Unavailable';
            await fulfill({ status: failure, json: { message: this.lastFailure } });
            return;
          }
          const delay = this.nextBlobDelay;
          this.nextBlobDelay = 0;
          if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
          await fulfill({ json: { sha: blobSha, node_id: blobSha, size: bytes.byteLength, url: `https://api.github.com${url.pathname}`, content: base64Lines(bytes), encoding: 'base64' } });
          return;
        }
      }
    }
    this.lastFailure = 'Not Found';
    await fulfill({ status: 404, json: { message: this.lastFailure } });
  }
}
