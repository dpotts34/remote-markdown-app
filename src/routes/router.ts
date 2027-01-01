export type Route = { screen: 'setup' } | { screen: 'folder'; path: string } | { screen: 'note'; path: string };

export function readRoute(): Route {
  const hash = location.hash.slice(1);
  try {
    if (hash.startsWith('/folder/')) return { screen: 'folder', path: decodeURIComponent(hash.slice('/folder/'.length)) };
    if (hash.startsWith('/note/')) return { screen: 'note', path: decodeURIComponent(hash.slice('/note/'.length)) };
    if (hash === '/folder') return { screen: 'folder', path: '' };
  } catch {
    return { screen: 'setup' };
  }
  return { screen: 'setup' };
}

export function routeTo(screen: 'folder' | 'note', path = ''): void {
  location.hash = `/${screen}/${encodeURIComponent(path)}`;
}
