import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const base = '/remote-markdown-app/';
const cacheVersion = 'remote-markdown-app-v1';

function appServiceWorker(): Plugin {
  return {
    name: 'app-service-worker',
    generateBundle(_options, bundle) {
      const files = [
        base,
        `${base}index.html`,
        ...Object.keys(bundle).filter(file => file !== 'index.html' && !file.endsWith('.map') && !file.startsWith('assets/pdf-') && !file.startsWith('assets/pdf.worker-')).map(file => `${base}${file}`),
        `${base}manifest.webmanifest`,
        `${base}icons/app-icon.svg`,
        `${base}icons/apple-touch-icon.png`,
      ];
      const versionHash = createHash('sha256').update(files.join('\\n'));
      versionHash.update(readFileSync(new URL('./index.html', import.meta.url)));
      for (const item of Object.values(bundle)) {
        versionHash.update(item.fileName);
        versionHash.update(item.type === 'chunk' ? item.code : item.source);
      }
      for (const file of ['manifest.webmanifest', 'icons/app-icon.svg', 'icons/apple-touch-icon.png']) {
        versionHash.update(readFileSync(new URL(`./public/${file}`, import.meta.url)));
      }
      const version = versionHash.digest('hex').slice(0, 12);
      const source = `const CACHE = ${JSON.stringify(`${cacheVersion}-${version}`)};
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async file => {
      const response = await fetch(new Request(file, { cache: 'reload' }));
      if (!response.ok) throw new Error('Could not precache an app file.');
      await cache.put(file, response);
    }));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('remote-markdown-app-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('message', event => {
  if (event.data === 'activate') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(${JSON.stringify(base)})) return;
  event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
});`;
      this.emitFile({ type: 'asset', fileName: 'service-worker.js', source });
    },
  };
}

export default defineConfig({
  base,
  plugins: [appServiceWorker()],
  build: { target: 'es2022' },
});
