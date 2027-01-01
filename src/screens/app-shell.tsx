import { useEffect, useState } from 'preact/hooks';
import { type LoadedFileList } from '../files/file-list';
import { listDrafts, readDraft } from '../edit/drafts';
import { RepositoryFileList, useRepositoryFileList } from '../files/repository-file-list';
import { readRoute, routeTo, routeToCreate, type Route } from '../routes/router';
import { goBack, observeScrollPositions } from '../routes/scroll';
import { readSettings, saveSettings, type SavedSettings } from '../session/settings';
import { NoteScreen } from './note';
import { SearchScreen } from './search';
import { SessionScreen } from './session';
import { CreateNoteScreen } from './create-note';

interface RouteProps {
  settings: SavedSettings;
  route: Route;
  onSettings(settings: SavedSettings): void;
  onQueryChange(query: string): void;
}

function RouteScreen({ settings, route, onSettings, onQueryChange }: RouteProps) {
  const { files, truncated, updateSha, addFile } = useRepositoryFileList();
  const draftPaths = new Set(listDrafts().filter(draft => draft.repo === settings.repo && readDraft(draft.repo, draft.path)?.baseSha === null).map(draft => draft.path));
  const createForPath = (path: string) => {
    const clean = path.replace(/\\/g, '/');
    const folder = clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '';
    const title = clean.slice(clean.lastIndexOf('/') + 1).replace(/\.md$/i, '');
    routeToCreate(folder, title);
  };
  return <>
    {truncated && <p role="alert" class="error incomplete-warning">GitHub returned an incomplete file list. Some notes or folders may be missing.</p>}
    {route.screen === 'create'
      ? <CreateNoteScreen key={`${route.folder}/${route.title ?? ''}`} settings={settings} files={files} folder={route.folder} title={route.title} onBack={() => routeTo('folder', route.folder)} onSaved={addFile} />
      : route.screen === 'note'
      ? <NoteScreen key={route.path} settings={settings} files={files} path={route.path} heading={route.heading} onCreate={createForPath} onBack={() => {
          const parent = route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '';
          goBack(() => routeTo('folder', parent));
        }} onSaved={updateSha} />
      : <SearchScreen files={files} query={route.screen === 'search' ? route.query : ''} folder={route.screen === 'search' ? route.folder : route.screen === 'folder' ? route.path : ''} showHidden={settings.showHidden} onHiddenChange={showHidden => onSettings({ ...settings, showHidden })} onQueryChange={onQueryChange} onCreate={folder => routeToCreate(folder)} draftPaths={draftPaths} onOpen={(nextPath, isFolder) => draftPaths.has(nextPath) ? createForPath(nextPath) : routeTo(isFolder ? 'folder' : 'note', nextPath)} />}
。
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
