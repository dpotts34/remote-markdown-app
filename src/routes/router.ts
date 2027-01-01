import { goBack, replaceHistoryState } from './scroll';

export type Route = { screen: 'setup' } | { screen: 'folder'; path: string } | { screen: 'note'; path: string; heading?: string } | { screen: 'pdf'; path: string; page?: number } | { screen: 'image'; path: string } | { screen: 'search'; query: string; folder: string } | { screen: 'create'; folder: string; title?: string };

export function readRoute(): Route {
  const hash = location.hash.slice(1);
  try {
    if (hash.startsWith('/folder/')) return { screen: 'folder', path: decodeURIComponent(hash.slice('/folder/'.length)) };
    if (hash.startsWith('/pdf/')) {
      const [routePath, query = ''] = hash.slice('/pdf/'.length).split('?');
      const requestedPage = Number(new URLSearchParams(query).get('page'));
      return { screen: 'pdf', path: decodeURIComponent(routePath), page: requestedPage > 0 ? requestedPage : undefined };
    }
    if (hash.startsWith('/image/')) return { screen: 'image', path: decodeURIComponent(hash.slice('/image/'.length)) };
    if (hash.startsWith('/note/')) {
      const target = hash.slice('/note/'.length);
      const split = target.indexOf('#');
      const path = split < 0 ? target : target.slice(0, split);
      const heading = split < 0 ? undefined : decodeURIComponent(target.slice(split + 1));
      return { screen: 'note', path: decodeURIComponent(path), heading };
    }
    if (hash.startsWith('/search/')) {
      const state = history.state && typeof history.state === 'object' ? history.state as Record<string, unknown> : {};
      return { screen: 'search', query: decodeURIComponent(hash.slice('/search/'.length)), folder: typeof state.remoteMarkdownSearchOrigin === 'string' ? state.remoteMarkdownSearchOrigin : '' };
    }
    if (hash.startsWith('/create/')) {
      const split = hash.indexOf('?');
      const target = split < 0 ? hash.slice('/create/'.length) : hash.slice('/create/'.length, split);
      const params = new URLSearchParams(split < 0 ? '' : hash.slice(split + 1));
      return { screen: 'create', folder: decodeURIComponent(target), title: params.get('title') ?? undefined };
    }
    if (hash === '/folder') return { screen: 'folder', path: '' };
  } catch {
    return { screen: 'setup' };
  }
  return { screen: 'setup' };
}

export function routeTo(screen: 'folder' | 'note' | 'pdf' | 'image' | 'search', path = '', heading?: string): void {
  const next = `#/${screen}/${encodeURIComponent(path)}${screen === 'note' && heading ? `#${encodeURIComponent(heading)}` : ''}`;
  if (screen === 'search') {
    const current = readRoute();
    const state = history.state && typeof history.state === 'object' ? history.state as Record<string, unknown> : {};
    const origin = typeof state.remoteMarkdownSearchOrigin === 'string' ? state.remoteMarkdownSearchOrigin : '';
    if (!path) {
      goBack(() => routeTo('folder', origin));
      return;
    }
    if (current.screen === 'search') {
      // One call per keystroke: Safari throws after 100 history updates in 30 seconds.
      history.replaceState({ ...state, remoteMarkdownVisibleRows: 100 }, '', next);
      return;
    }
    location.hash = next;
    replaceHistoryState({
      remoteMarkdownSearchOrigin: current.screen === 'folder' ? current.path : '',
      remoteMarkdownVisibleRows: 100,
    });
    return;
  }
  if (location.hash === next) return;
  location.hash = next;
  if (screen === 'folder') replaceHistoryState({ remoteMarkdownVisibleRows: 100 });
}

export function routeToCreate(folder: string, title?: string): void {
  const query = title === undefined ? '' : `?title=${encodeURIComponent(title)}`;
  location.hash = `#/create/${encodeURIComponent(folder)}${query}`;
}

export function routeToSavedNote(path: string): void {
  history.replaceState(history.state, '', `#/note/${encodeURIComponent(path)}`);
  dispatchEvent(new HashChangeEvent('hashchange'));
}
