import { useEffect, useState } from 'preact/hooks';
import { type NoteFile } from '../files/file-list';
import { RepositoryFileList, useRepositoryFileList } from '../files/repository-file-list';
import { readRoute, routeTo, type Route } from '../routes/router';
import { readSettings, type SavedSettings } from '../session/settings';
import { FolderScreen } from './folder';
import { NoteScreen } from './note';
import { SessionScreen } from './session';

interface RouteProps {
  settings: SavedSettings;
  route: Route;
}

function RouteScreen({ settings, route }: RouteProps) {
  const { files } = useRepositoryFileList();
  if (route.screen === 'note') {
    const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
    return <NoteScreen key={route.path} settings={settings} files={files} path={route.path} onBack={() => routeTo('folder', parent)} />;
  }
  const path = route.screen === 'folder' ? route.path : '';
  return <FolderScreen files={files} path={path} onOpen={(nextPath, isFolder) => routeTo(isFolder ? 'folder' : 'note', nextPath)} onBack={nextPath => routeTo('folder', nextPath)} />;
}

export function AppShell() {
  const [settings, setSettings] = useState<SavedSettings | null>(readSettings);
  const [initialFiles, setInitialFiles] = useState<NoteFile[] | null>(null);
  const [route, setRoute] = useState(readRoute);
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    addEventListener('online', update);
    addEventListener('offline', update);
    return () => {
      removeEventListener('online', update);
      removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  function connected(next: SavedSettings, files: NoteFile[]) {
    setInitialFiles(files);
    setSettings(next);
    routeTo('folder');
  }

  if (offline && !settings) return <main class="panel offline-screen"><h1>You’re offline</h1><p>Connect to the internet, then try again.</p><button type="button" onClick={() => location.reload()}>Try again</button></main>;
  if (!settings) return <SessionScreen initialRepo="" initialToken="" onConnected={connected} />;
  if (route.screen === 'setup') {
    routeTo('folder');
    return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  }
  return <>
    <RepositoryFileList settings={settings} initialFiles={initialFiles}><RouteScreen settings={settings} route={route} /></RepositoryFileList>
    {offline && <p role="status" class="offline-banner">You’re offline. Connect to the internet to retry.</p>}
  </>;
}
