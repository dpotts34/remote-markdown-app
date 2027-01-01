import { useEffect, useRef, useState } from 'preact/hooks';
import { isAttachment, type LoadedFileList } from '../files/file-list';
import { folderOf, titleOf } from '../files/paths';
import { listDrafts, readDraft, removeAllDrafts } from '../edit/drafts';
import { RepositoryFileList, useRepositoryFileList } from '../files/repository-file-list';
import { readRoute, routeTo, routeToCreate, routeToSavedNote, type Route } from '../routes/router';
import { goBack, observeScrollPositions } from '../routes/scroll';
import { clearSettings, readSettings, saveSettings, type SavedSettings } from '../session/settings';
import { abortPendingRequests, getRepository } from '../github/api';
import { waitForRunningSave } from '../edit/save';
import { NoteScreen } from './note';
import { PdfScreen } from './pdf';
import { ImageScreen } from './image';
import { SearchScreen } from './search';
import { SessionScreen } from './session';
import { CreateNoteScreen } from './create-note';

interface RouteProps {
  settings: SavedSettings;
  route: Route;
  onSettings(settings: SavedSettings): void;
  onQueryChange(query: string): void;
  retrySignal: number;
}

function RouteScreen({ settings, route, onSettings, onQueryChange, retrySignal }: RouteProps) {
  const { files, loaded, truncated, refreshVersion, recordSave, currentFiles } = useRepositoryFileList();
  const repoDrafts = listDrafts().filter(draft => draft.repo === settings.repo);
  const draftPaths = new Set(repoDrafts.map(draft => draft.path));
  const isNewDraft = (path: string) => {
    const draft = draftPaths.has(path) ? readDraft(settings.repo, path) : null;
    return draft?.baseSha === null && draft.sha === '';
  };

  function backToFolder(path: string) {
    goBack(() => routeTo('folder', folderOf(path)));
  }

  function createScreen(folder: string, title?: string) {
    return <CreateNoteScreen key={`${folder}/${title ?? ''}`} settings={settings} files={files} currentFiles={currentFiles} folder={folder} title={title} onBack={() => goBack(() => routeTo('folder', folder))} onSaved={(path, sha, commit) => {
      recordSave(path, sha, commit);
      routeToSavedNote(path);
    }} />;
  }

  function screen() {
    if (route.screen === 'create') return createScreen(route.folder, route.title);
    if (route.screen === 'note' && isNewDraft(route.path)) return createScreen(folderOf(route.path), titleOf(route.path));
    // Without the list, only drafts can be shown truthfully.
    if (!loaded && !(route.screen === 'note' ? draftPaths.has(route.path) : draftPaths.size)) return null;
    if (route.screen === 'image') return <ImageScreen settings={settings} files={files} path={route.path} onBack={() => backToFolder(route.path)} />;
    if (route.screen === 'pdf') return <PdfScreen settings={settings} files={files} path={route.path} page={route.page} onBack={() => backToFolder(route.path)} />;
    if (route.screen === 'note') {
      return <NoteScreen key={route.path} settings={settings} files={files} path={route.path} refreshVersion={refreshVersion} heading={route.heading} retrySignal={retrySignal} onSaved={recordSave}
        onBack={() => backToFolder(route.path)}
        onOpen={path => routeTo('note', path)}
        onCreate={path => {
          history.replaceState(history.state, '', `#/create/${encodeURIComponent(folderOf(path))}?title=${encodeURIComponent(titleOf(path))}`);
          dispatchEvent(new HashChangeEvent('hashchange'));
        }} />;
    }
    return <SearchScreen files={files} draftPaths={draftPaths} showHidden={settings.showHidden}
      query={route.screen === 'search' ? route.query : ''}
      folder={route.screen === 'search' ? route.folder : route.screen === 'folder' ? route.path : ''}
      onHiddenChange={showHidden => onSettings({ ...settings, showHidden })}
      onQueryChange={onQueryChange}
      onCreate={folder => routeToCreate(folder)}
      onOpen={(path, isFolder) => {
        if (isFolder) routeTo('folder', path);
        else if (/\.pdf$/i.test(path)) routeTo('pdf', path);
        else routeTo(isAttachment(path) ? 'image' : 'note', path);
      }} />;
  }

  return <>
    {truncated && <p role="alert" class="error incomplete-warning">GitHub returned an incomplete file list. Some notes or folders may be missing.</p>}
    {screen()}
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
    // The first render may already have changed the address.
    update();
    return () => removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    const signedOutElsewhere = () => {
      if (!settings || readSettings()) return;
      abortPendingRequests();
      setSettings(null);
      setInitialFiles(null);
      setNeedsToken(false);
      setSignOutDrafts(null);
    };
    addEventListener('storage', signedOutElsewhere);
    return () => removeEventListener('storage', signedOutElsewhere);
  }, [settings]);

  function connected(next: SavedSettings, files: LoadedFileList | null) {
    if (files) setInitialFiles(files);
    setSettings(next);
    if (needsToken) setRetrySignal(value => value + 1);
    else routeTo('folder');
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
    clearSettings();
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
  return <RepositoryFileList settings={settings} initialFiles={initialFiles} retrySignal={retrySignal}><>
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
