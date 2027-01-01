const POSITIONS_KEY = 'remote-markdown-scroll';
const positions = readKeptPositions();
const ENTRY_KEY = 'remoteMarkdownEntry';
const ENTRY_DEPTH = 'remoteMarkdownDepth';
let serial = 0;
let activeKey = '';
let activeDepth = 0;
let recordingPaused = true;

function readKeptPositions(): Map<string, number> {
  try {
    const kept = sessionStorage.getItem(POSITIONS_KEY);
    sessionStorage.removeItem(POSITIONS_KEY);
    return new Map(kept ? JSON.parse(kept) as Array<[string, number]> : []);
  } catch {
    return new Map();
  }
}

/** Hands the scroll positions to the next page load. */
export function keepScrollPositions(): void {
  try {
    sessionStorage.setItem(POSITIONS_KEY, JSON.stringify([...positions]));
  } catch {
    // Without storage, the reloaded page starts at the top.
  }
}

function stateObject(): Record<string, unknown> {
  return history.state && typeof history.state === 'object' ? history.state as Record<string, unknown> : {};
}

function uniqueKey(): string {
  return `${Date.now()}-${++serial}`;
}

export function replaceHistoryState(update: Record<string, unknown>): void {
  history.replaceState({ ...stateObject(), ...update }, '');
}

function setEntry(key: string, depth: number): void {
  replaceHistoryState({ [ENTRY_KEY]: key, [ENTRY_DEPTH]: depth });
  activeKey = key;
  activeDepth = depth;
}

function ensureCurrentEntry(): void {
  const state = stateObject();
  const key = typeof state[ENTRY_KEY] === 'string' ? state[ENTRY_KEY] as string : '';
  const depth = typeof state[ENTRY_DEPTH] === 'number' ? state[ENTRY_DEPTH] as number : 0;
  if (!key) setEntry(uniqueKey(), depth);
  else {
    activeKey = key;
    activeDepth = depth;
  }
}

export function observeScrollPositions(): () => void {
  ensureCurrentEntry();
  recordingPaused = false;
  const record = () => {
    if (!recordingPaused) positions.set(activeKey, window.scrollY);
  };
  const routeChanged = () => {
    recordingPaused = true;
    const state = stateObject();
    const key = typeof state[ENTRY_KEY] === 'string' ? state[ENTRY_KEY] as string : '';
    const depth = typeof state[ENTRY_DEPTH] === 'number' ? state[ENTRY_DEPTH] as number : 0;
    if (!key || key === activeKey) setEntry(uniqueKey(), activeDepth + 1);
    else {
      activeKey = key;
      activeDepth = depth;
    }
  };
  addEventListener('scroll', record, { passive: true });
  addEventListener('hashchange', routeChanged);
  return () => {
    removeEventListener('scroll', record);
    removeEventListener('hashchange', routeChanged);
  };
}

export function restoreScrollPosition(): boolean {
  const position = positions.get(activeKey);
  if (position === undefined) return false;
  window.scrollTo(0, position);
  return true;
}

export function finishScrollRestore(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => { recordingPaused = false; }));
}

export function goBack(fallback: () => void): void {
  ensureCurrentEntry();
  if (activeDepth > 0) history.back();
  else fallback();
}
