import { hasUnstoredDrafts } from './edit/drafts';
import { isSaving } from './edit/save';
import { readRoute } from './routes/router';
import { keepScrollPositions } from './routes/scroll';

/** Reloading must not lose or interrupt anything that isn't stored yet. */
function canReload(): boolean {
  return !isSaving() && !hasUnstoredDrafts() && readRoute().screen !== 'create'
    && !document.activeElement?.matches('input, textarea, select')
    && !document.querySelector('textarea, .confirm-backdrop')
    && ![...document.querySelectorAll<HTMLInputElement>('input:not([type=checkbox]):not([type=search])')].some(input => input.value);
}

/** Looks for a new version whenever the app is opened or shown again, and switches to it at the first harmless moment. */
export function keepAppUpdated(): void {
  if (!('serviceWorker' in navigator)) return;
  const worker = navigator.serviceWorker;
  let registration: ServiceWorkerRegistration | undefined;
  let replaced = false;

  function update() {
    if (!(replaced || registration?.waiting) || !canReload()) return;
    if (replaced) {
      keepScrollPositions();
      location.reload();
    } else registration!.waiting!.postMessage('activate');
  }

  async function register() {
    registration = await worker.register('/remote-markdown-app/service-worker.js', { scope: '/remote-markdown-app/' });
    update();
    registration.addEventListener('updatefound', () => {
      const installing = registration!.installing;
      installing?.addEventListener('statechange', () => {
        // Never reload under someone who is reading. Leaving or reopening the note is soon enough.
        if (installing.state === 'installed' && ['setup', 'folder', 'search'].includes(readRoute().screen)) update();
      });
    });
  }

  worker.addEventListener('controllerchange', () => {
    replaced = true;
    update();
  });
  // Other listeners must finish recording the new address first.
  addEventListener('hashchange', () => setTimeout(update));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    update();
    registration?.update().catch(() => undefined);
  });
  if (document.readyState === 'complete') void register();
  else addEventListener('load', () => void register(), { once: true });
}
