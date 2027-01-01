import { useEffect, useState } from 'preact/hooks';
import { readRoute, routeTo } from '../routes/router';
import { readSettings, type SavedSettings } from '../session/settings';
import { FileListScreen } from './file-list';
import { NoteScreen } from './note';
import { SessionScreen } from './session';

export function AppShell() {
  const [settings, setSettings] = useState<SavedSettings | null>(readSettings);
  const [route, setRoute] = useState(readRoute);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  function connected(next: SavedSettings) {
    setSettings(next);
    routeTo('folder');
  }

  function openPath(path: string, isFolder: boolean) {
    routeTo(isFolder ? 'folder' : 'note', path);
  }

  if (!settings) return <SessionScreen initialRepo="" initialToken="" onConnected={connected} />;
  if (route.screen === 'setup') {
    routeTo('folder');
    return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  }
  if (route.screen === 'note') {
    const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
    return <NoteScreen key={route.path} settings={settings} path={route.path} onBack={() => routeTo('folder', parent)} />;
  }
  return <FileListScreen settings={settings} path={route.path} onOpen={openPath} onBack={path => routeTo('folder', path)} />;
}
