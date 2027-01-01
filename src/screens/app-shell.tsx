import { useEffect, useState } from 'preact/hooks';
import { type LoadedFileList } from '../files/file-list';
import { RepositoryFileList, useRepositoryFileList } from '../files/repository-file-list';
import { readRoute, routeTo, type Route } from '../routes/router';
import { goBack, observeScrollPositions } from '../routes/scroll';
import { readSettings, saveSettings, type SavedSettings } from '../session/settings';
import { listDrafts, removeAllDrafts } from '../edit/drafts';
import { NoteScreen } from './note';
import { SearchScreen } from './search';
import { SessionScreen } from './session';

interface RouteProps {
  settings: SavedSettings;
  route: Route;
  onSettings(settings: SavedSettings): void;
  onQueryChange(query: string): void;
}

function RouteScreen({ settings, route, onSettings, onQueryChange }: RouteProps) {
  const { files, truncated, updateSha } = useRepositoryFileList();
  return <>
    {truncated && <p role="alert" class="error incomplete-warning">GitHub returned an incomplete file list. Some notes or folders may be missing.</p>}
    {route.screen === 'note'
      ? <NoteScreen key={route.path} settings={settings} files={files} path={route.path} heading={route.heading} onBack={() => {
          const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
          goBack(() => routeTo('folder', parent));
        }} onSaved={updateSha} />
      : <SearchScreen files={files} query={route.screen === 'search' ? route.query : ''} folder={route.screen === 'folder' ? route.path : ''} showHidden={settings.showHidden} onHiddenChange={showHidden => onSettings({ ...settings, showHidden })} onQueryChange={onQueryChange} onOpen={(nextPath, isFolder) => routeTo(isFolder ? 'folder' : 'note', nextPath)} />}
  </>;
}

export function AppShell() {
  const [settings, setSettings] = useState<SavedSettings | null>(readSettings);
  const [initialFiles, setInitialFiles] = useState<LoadedFileList | null>(null);
  const [route, setRoute] = useState(readRoute);
  const [needsToken, setNeedsToken] = useState(false);
  const [offline, setOffline] = useState(false);
  const [connectionRevision, setConnectionRevision] = useState(0);

  useEffect(() => observeScrollPositions(), []);
  useEffect(() => {
    const expired = () => setNeedsToken(true);
    const disconnected = () => setOffline(true);
    const online = () => {
      setOffline(false);
      setConnectionRevision(value => value + 1);
    };
    addEventListener('remote-markdown-unauthorized', expired);
    addEventListener('remote-markdown-offline', disconnected);
    addEventListener('online', online);
    return () => {
      removeEventListener('remote-markdown-unauthorized', expired);
      removeEventListener('remote-markdown-offline', disconnected);
      removeEventListener('online', online);
    };
  }, []);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  function connected(next: SavedSettings, files: LoadedFileList) {
    setInitialFiles(files);
    setSettings(next);
    if (!needsToken) routeTo('folder');
    setNeedsToken(false);
  }

  function signOut() {
    const drafts = listDrafts();
    if (drafts.length && !window.confirm(`Sign out and remove these drafts?\n\n${drafts.map(draft => draft.path).join('\n')}\n\nThis cannot be undone.`)) return;
    if (drafts.length) removeAllDrafts();
    localStorage.removeItem('remote-markdown-settings');
    setSettings(null);
    setInitialFiles(null);
    setNeedsToken(false);
    routeTo('setup');
  }


  if (!settings) return <SessionScreen initialRepo="" initialToken="" onConnected={connected} />;
  if (needsToken) return <SessionScreen initialRepo={settings.repo} initialToken="" tokenOnly onCancel={() => setNeedsToken(false)} onConnected={connected} />;
  if (route.screen === 'setup') {
    routeTo('folder');
    return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  }
  return <RepositoryFileList key={connectionRevision} settings={settings} initialFiles={initialFiles}><>
    {offline && <p role="status" class="offline-message">You’re offline. Reconnect to continue.</p>}
    <RouteScreen settings={settings} route={route} onSettings={next => {
    saveSettings(next);
    setSettings(next);
  }} onQueryChange={query => {
    routeTo('search', query);
    if (query) setRoute(readRoute());
  }} />
    {route.screen === 'folder' && <button type="button" class="sign-out-button" onClick={signOut}>Sign out</button>}
  </></RepositoryFileList>;
}
