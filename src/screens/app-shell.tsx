import { useEffect, useState } from 'preact/hooks';
import { type LoadedFileList } from '../files/file-list';
import { RepositoryFileList, useRepositoryFileList } from '../files/repository-file-list';
import { readRoute, routeTo, type Route } from '../routes/router';
import { goBack, observeScrollPositions } from '../routes/scroll';
import { readSettings, saveSettings, type SavedSettings } from '../session/settings';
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
}

function RouteScreen({ settings, route, onSettings, onQueryChange }: RouteProps) {
  const { files, truncated, updateSha } = useRepositoryFileList();
  return <>
    {truncated && <p role="alert" class="error incomplete-warning">GitHub returned an incomplete file list. Some notes or folders may be missing.</p>}
    {route.screen === 'image'
      ? <ImageScreen settings={settings} files={files} path={route.path} onBack={() => {
          const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
          goBack(() => routeTo('folder', parent));
        }} />
      : route.screen === 'note'
      ? <NoteScreen key={route.path} settings={settings} files={files} path={route.path} heading={route.heading} onBack={() => {
          const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
          goBack(() => routeTo('folder', parent));
        }} onSaved={updateSha} />
      : route.screen === 'pdf'
        ? <PdfScreen settings={settings} files={files} path={route.path} page={route.page} onBack={() => {
            const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
            goBack(() => routeTo('folder', parent));
          }} />
        : <SearchScreen files={files} query={route.screen === 'search' ? route.query : ''} folder={route.screen === 'folder' ? route.path : ''} showHidden={settings.showHidden} onHiddenChange={showHidden => onSettings({ ...settings, showHidden })} onQueryChange={onQueryChange} onOpen={(nextPath, isFolder) => routeTo(isFolder ? 'folder' : nextPath.toLowerCase().endsWith('.pdf') ? 'pdf' : /\.(?:png|jpe?g|gif|webp|bmp|ico|svg|avif|heic)$/i.test(nextPath) ? 'image' : 'note', nextPath)} />}
  </>;
}

export function AppShell() {
  const [settings, setSettings] = useState<SavedSettings | null>(readSettings);
  const [initialFiles, setInitialFiles] = useState<LoadedFileList | null>(null);
  const [route, setRoute] = useState(readRoute);

  useEffect(() => observeScrollPositions(), []);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  function connected(next: SavedSettings, files: LoadedFileList) {
    setInitialFiles(files);
    setSettings(next);
    routeTo('folder');
  }


  if (!settings) return <SessionScreen initialRepo="" initialToken="" onConnected={connected} />;
  if (route.screen === 'setup') {
    routeTo('folder');
    return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  }
  return <RepositoryFileList settings={settings} initialFiles={initialFiles}><RouteScreen settings={settings} route={route} onSettings={next => {
    saveSettings(next);
    setSettings(next);
  }} onQueryChange={query => {
    routeTo('search', query);
    if (query) setRoute(readRoute());
  }} /></RepositoryFileList>;
}
