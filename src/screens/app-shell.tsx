import { useEffect, useRef, useState } from 'preact/hooks';
import { type LoadedFileList } from '../files/file-list';
import { RepositoryFileList, useRepositoryFileList } from '../files/repository-file-list';
import { readRoute, routeTo, type Route } from '../routes/router';
import { goBack, observeScrollPositions } from '../routes/scroll';
import { readSettings, saveSettings, type SavedSettings } from '../session/settings';
import { listDrafts, removeAllDrafts } from '../edit/drafts';
import { abortPendingRequests, getRepository } from '../github/api';
import { waitForRunningSave } from '../edit/save';
import { NoteScreen } from './note';
import { PdfScreen } from './pdf';
import { ImageScreen } from './image';
import { SearchScreen } from './search';
import { SessionScreen } from './session';

interface RouteProps {
  settings: SavedSettings;
  route: Route;
  onSettings(settings: SavedSettings): void;
  onQueryChange(query: string): void;
  retrySignal: number;
}

function RouteScreen({ settings, route, onSettings, onQueryChange, retrySignal }: RouteProps) {
  const { files, truncated, refreshVersion, refreshing, changed, refreshError, pullPrompt, refresh, updateSha } = useRepositoryFileList();
  return <>
    {truncated && <p role="alert" class="error incomplete-warning">GitHub returned an incomplete file list. Some notes or folders may be missing.</p>}
    {route.screen === 'image'
      ? <ImageScreen settings={settings} files={files} path={route.path} onBack={() => {
          const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
          goBack(() => routeTo('folder', parent));
        }} />
      : route.screen === 'note'
      ? <NoteScreen key={route.path} settings={settings} files={files} path={route.path} refreshVersion={refreshVersion} heading={route.heading} retrySignal={retrySignal} refreshing={refreshing} changed={changed} refreshError={refreshError} pullPrompt={pullPrompt} refresh={refresh} onBack={() => {
          const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
          goBack(() => routeTo('folder', parent));
        }} onOpen={nextPath => routeTo('note', nextPath)} onSaved={updateSha} />
      : route.screen === 'pdf'
        ? <PdfScreen settings={settings} files={files} path={route.path} page={route.page} onBack={() => {
            const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
            goBack(() => routeTo('folder', parent));
          }} />
        : <SearchScreen files={files} query={route.screen === 'search' ? route.query : ''} folder={route.screen === 'folder' ? route.path : ''} showHidden={settings.showHidden} onHiddenChange={showHidden => onSettings({ ...settings, showHidden })} onQueryChange={onQueryChange} onOpen={(nextPath, isFolder) => routeTo(isFolder ? 'folder' : nextPath.toLowerCase().endsWith('.pdf') ? 'pdf' : /\.(?:png|jpe?g|gif|webp|bmp|ico|svg|avif|heic)$/i.test(nextPath) ? 'image' : 'note', nextPath)} refreshing={refreshing} changed={changed} refreshError={refreshError} pullPrompt={pullPrompt} refresh={refresh} />}
  </>;
}

export function AppShell() {
  const [settings, setSettings] = useState<SavedSettings | null>(readSettings);
  const [initialFiles, setInitialFiles] = useState<LoadedFileList | null>(null);
  const [route, setRoute] = useState(readRoute);
  const [needsToken, setNeedsToken] = useState(false);
  const [offline, setOffline] = useState(false);
  // The connection can return before the handlers below are set up again with new state.
  const offlineNow = useRef(false);
  const [retrySignal, setRetrySignal] = useState(0);
  const [signOutDrafts, setSignOutDrafts] = useState<Array<{ repo: string; path: string }> | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => observeScrollPositions(), []);
  useEffect(() => {
    const expired = () => { if (settings) setNeedsToken(true); };
    const disconnected = () => {
      offlineNow.current = true;
      setOffline(true);
    };
    const online = () => {
      if (!offlineNow.current) return;
      offlineNow.current = false;
      setOffline(false);
      setRetrySignal(value => value + 1);
    };
    addEventListener('remote-markdown-unauthorized', expired);
    addEventListener('remote-markdown-offline', disconnected);
    addEventListener('remote-markdown-online', online);
    addEventListener('online', online);
    return () => {
      removeEventListener('remote-markdown-unauthorized', expired);
      removeEventListener('remote-markdown-offline', disconnected);
      removeEventListener('remote-markdown-online', online);
      removeEventListener('online', online);
    };
  }, [settings]);

  // iOS doesn't always report that the connection is back. Any reply from GitHub does.
  useEffect(() => {
    if (!offline || !settings) return;
    const [owner, repo] = settings.repo.split('/');
    const probe = () => {
      if (!document.hidden) getRepository(owner, repo, settings.token).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', probe);
    const timer = setInterval(probe, 30_000);
    return () => {
      document.removeEventListener('visibilitychange', probe);
      clearInterval(timer);
    };
  }, [settings, offline]);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  function connected(next: SavedSettings, files: LoadedFileList | null) {
    if (files) setInitialFiles(files);
    setSettings(next);
    if (!needsToken) routeTo('folder');
    setNeedsToken(false);
  }

  function signOut() {
    const drafts = listDrafts();
    if (drafts.length) {
      setSignOutDrafts(drafts);
      return;
    }
    finishSignOut();
  }

  async function finishSignOut() {
    setSigningOut(true);
    if (signOutDrafts?.length) {
      await Promise.all(signOutDrafts.map(draft => waitForRunningSave(draft.repo, draft.path)));
      abortPendingRequests();
      removeAllDrafts();
    } else {
      abortPendingRequests();
    }
    localStorage.removeItem('remote-markdown-settings');
    setSignOutDrafts(null);
    setSettings(null);
    setInitialFiles(null);
    setNeedsToken(false);
    setSigningOut(false);
  }


  if (!settings) return <SessionScreen initialRepo="" initialToken="" onConnected={connected} />;
  if (route.screen === 'setup') {
    routeTo('folder');
    return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  }
  return <RepositoryFileList settings={settings} initialFiles={initialFiles}><>
    {offline && <p role="status" class="offline-message">You’re offline. Reconnect to continue.</p>}
    <RouteScreen settings={settings} route={route} retrySignal={retrySignal} onSettings={next => {
    saveSettings(next);
    setSettings(next);
  }} onQueryChange={query => {
    routeTo('search', query);
    if (query) setRoute(readRoute());
  }} />
    {route.screen === 'folder' && <button type="button" class="sign-out-button" onClick={signOut}>Sign out</button>}
    {needsToken && <SessionScreen initialRepo={settings.repo} initialToken="" tokenOnly onCancel={() => setNeedsToken(false)} onConnected={connected} />}
    {signOutDrafts && <div class="confirm-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="signout-heading" class="panel confirm-panel">
      <h1 id="signout-heading">Sign out and remove drafts?</h1>
      <p>The following drafts will be removed from this phone:</p>
      <ul class="signout-drafts">{signOutDrafts.map(draft => <li>{draft.path}</li>)}</ul>
      <button type="button" onClick={() => void finishSignOut()} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out and remove drafts'}</button>
      <button type="button" class="secondary-button" onClick={() => setSignOutDrafts(null)} disabled={signingOut}>Keep drafts</button>
    </section></div>}
  </></RepositoryFileList>;
}
