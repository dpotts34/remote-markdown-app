export type Route = { screen: 'setup' } | { screen: 'folder'; path: string } | { screen: 'note'; path: string; heading?: string } | { screen: 'search'; query: string };

export function readRoute(): Route {
  const hash = location.hash.slice(1);
  try {
    if (hash.startsWith('/folder/')) return { screen: 'folder', path: decodeURIComponent(hash.slice('/folder/'.length)) };
    if (hash.startsWith('/note/')) {
      const target = hash.slice('/note/'.length);
      const split = target.indexOf('#');
      const path = split < 0 ? target : target.slice(0, split);
      const heading = split < 0 ? undefined : decodeURIComponent(target.slice(split + 1));
      return { screen: 'note', path: decodeURIComponent(path), heading };
    }
    if (hash.startsWith('/search/')) return { screen: 'search', query: decodeURIComponent(hash.slice('/search/'.length)) };
    if (hash === '/folder') return { screen: 'folder', path: '' };
  } catch {
    return { screen: 'setup' };
  }
  return { screen: 'setup' };
}

export function routeTo(screen: 'folder' | 'note' | 'search', path = '', heading?: string): void {
  const next = `#/${screen}/${encodeURIComponent(path)}${screen === 'note' && heading ? `#${encodeURIComponent(heading)}` : ''}`;
  if (location.hash === next) return;
  if (screen === 'search') history.replaceState(null, '', next);
  else location.hash = next;
}
