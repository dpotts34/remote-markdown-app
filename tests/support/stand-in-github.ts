import { createHash } from 'node:crypto';
import type { Page, Route } from '@playwright/test';

export const FIXTURE_TOKEN = 'fixture-token';
export const DEFAULT_REPO = 'demo/notes';
export const DEFAULT_NOTES = new Map<string, string>([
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
  lastFailure = '';
  readonly requests: Array<{ method: string; path: string; headers: Record<string, string> }> = [];
  private offline = false;
  private nextBlobDelay = 0;
  private readonly truncated: boolean;

  constructor(options: Options = {}) {
    this.repo = options.repo ?? DEFAULT_REPO;
    this.token = options.token ?? FIXTURE_TOKEN;
    this.files = new Map(options.files ?? DEFAULT_NOTES);
    this.truncated = options.truncated ?? false;
  }

  goOffline(): void {
    this.offline = true;
  }

  goOnline(): void {
    this.offline = false;
  }
  delayNextBlob(milliseconds: number): void {
    this.nextBlobDelay = milliseconds;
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
        return originalFetch(request);
      }) as typeof window.fetch;
    }, { allowedHeaders: [...ALLOWED_CUSTOM_HEADERS] });
    await page.route('https://api.github.com/**', route => this.handle(route));
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const requestUrl = new URL(request.url());
    this.requests.push({ method: request.method(), path: requestUrl.pathname, headers: request.headers() });
    if (this.offline) {
      await route.abort('failed');
      return;
    }

    const headers = request.headers();
    const fulfill = (options: Parameters<Route['fulfill']>[0] = {}) => route.fulfill({
      ...options,
      headers: { ...(options?.headers as Record<string, string> | undefined), 'Access-Control-Allow-Origin': '*' },
    });
    if (headers.authorization !== `Bearer ${this.token}`) {
      this.lastFailure = 'Bad credentials';
      await fulfill({ status: 401, json: { message: this.lastFailure } });
      return;
    }

    const url = requestUrl;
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
    if (url.pathname === `${prefix}/git/trees/main` && url.searchParams.get('recursive') === '1') {
      await fulfill({ json: { sha: tree.root.sha, truncated: this.truncated, tree: tree.entries } });
      return;
    }
    if (url.pathname === `${prefix}/git/ref/heads/main`) {
      await fulfill({ json: { ref: 'refs/heads/main', object: { sha: tree.commitSha, type: 'commit' } } });
      return;
    }
    const blobPrefix = `${prefix}/git/blobs/`;
    if (url.pathname.startsWith(blobPrefix)) {
      const sha = url.pathname.slice(blobPrefix.length);
      for (const content of this.files.values()) {
        const bytes = blobBytes(content);
        const blobSha = sha1('blob', bytes);
        if (blobSha === sha) {
          const delay = this.nextBlobDelay;
          this.nextBlobDelay = 0;
          if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
          await fulfill({ json: { sha: blobSha, node_id: blobSha, size: bytes.byteLength, url: `https://api.github.com${url.pathname}`, content: bytes.toString('base64'), encoding: 'base64' } });
          return;
        }
      }
    }
    this.lastFailure = 'Not Found';
    await fulfill({ status: 404, json: { message: this.lastFailure } });
  }
}
