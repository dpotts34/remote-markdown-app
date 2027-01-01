const positions = new Map<string, number>();
const entries: string[] = [];
const ENTRY_KEY = 'remoteMarkdownEntry';
let serial = 0;

function currentEntry(): string {
  const state = history.state && typeof history.state === 'object' ? history.state as Record<string, unknown> : {};
  let key = typeof state[ENTRY_KEY] === 'string' ? state[ENTRY_KEY] as string : '';
  if (!key) {
    key = `${Date.now()}-${++serial}`;
    history.replaceState({ ...state, [ENTRY_KEY]: key }, '');
  }
  return key;
}

export function observeScrollPositions(): () => void {
  const record = () => positions.set(currentEntry(), window.scrollY);
  const routeChanged = () => {
    const key = currentEntry();
    if (entries.at(-1) !== key) entries.push(key);
  };
  routeChanged();
  addEventListener('scroll', record, { passive: true });
  addEventListener('hashchange', routeChanged);
  return () => {
    removeEventListener('scroll', record);
    removeEventListener('hashchange', routeChanged);
  };
}

export function restoreScrollPosition(): boolean {
  const position = positions.get(currentEntry());
  if (position === undefined) return false;
  window.scrollTo(0, position);
  return true;
}

export function goBack(fallback: () => void): void {
  const key = currentEntry();
  const index = entries.lastIndexOf(key);
  if (index > 0) history.back();
  else fallback();
}
