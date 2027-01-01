import { goBack, replaceHistoryState } from './scroll';
import { isImage, isPdf } from '../files/file-kind';
import { INITIAL_VISIBLE_ROWS, VISIBLE_ROWS_KEY } from './list-depth';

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
      history.replaceState({ ...state, [VISIBLE_ROWS_KEY]: INITIAL_VISIBLE_ROWS }, '', next);
      return;
    }
    location.hash = next;
    replaceHistoryState({
      remoteMarkdownSearchOrigin: current.screen === 'folder' ? current.path : '',
      [VISIBLE_ROWS_KEY]: INITIAL_VISIBLE_ROWS,
    });
    return;
  }
  if (location.hash === next) return;
  location.hash = next;
  if (screen === 'folder') replaceHistoryState({ [VISIBLE_ROWS_KEY]: INITIAL_VISIBLE_ROWS });
}

const SEARCH_EVERYWHERE_KEY = 'remoteMarkdownSearchEverywhere';

/** Whether this search looks outside the folder it was started in. Each new search starts inside it. */
export function readSearchEverywhere(): boolean {
  return (history.state as Record<string, unknown> | null)?.[SEARCH_EVERYWHERE_KEY] === true;
}

export function saveSearchEverywhere(everywhere: boolean): void {
  replaceHistoryState({ [SEARCH_EVERYWHERE_KEY]: everywhere, [VISIBLE_ROWS_KEY]: INITIAL_VISIBLE_ROWS });
}

export function hrefForFolder(path: string): string {
  return `#/folder/${encodeURIComponent(path)}`;
}

/** The fragment is a heading or block in a note, or `page=3` in a PDF. */
export function hrefForFile(path: string, fragment = ''): string {
  const target = encodeURIComponent(path);
  if (isPdf(path)) return `#/pdf/${target}${/^page=\d+$/i.test(fragment) ? `?${fragment}` : ''}`;
  if (isImage(path)) return `#/image/${target}`;
  return `#/note/${target}${fragment ? `#${encodeURIComponent(fragment)}` : ''}`;
}

export function hrefForCreate(folder: string, title?: string): string {
  const query = title === undefined ? '' : `?title=${encodeURIComponent(title)}`;
  return `#/create/${encodeURIComponent(folder)}${query}`;
}

export function routeToCreate(folder: string, title?: string): void {
  location.hash = hrefForCreate(folder, title);
}

export function routeToSavedNote(path: string): void {
  history.replaceState(history.state, '', hrefForFile(path));
  dispatchEvent(new HashChangeEvent('hashchange'));
}
