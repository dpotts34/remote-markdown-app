import { isNote } from '../files/file-kind';
import { folderOf, titleOf } from '../files/paths';
import { useLayoutEffect, useState } from 'preact/hooks';
import { isHidden, type RepoEntry } from '../files/file-list';
import type { SavedSettings } from '../session/settings';
import { FolderScreen } from './folder';
import { hrefForFile, routeTo } from '../routes/router';
import { INITIAL_VISIBLE_ROWS, readVisibleRows, saveVisibleRows } from '../routes/list-depth';
import { finishScrollRestore, restoreScrollPosition } from '../routes/scroll';

interface Props {
  files: RepoEntry[];
  query: string;
  folder: string;
  settings: SavedSettings;
  onSettings(settings: SavedSettings): void;
  onQueryChange(query: string): void;
  onOpen(path: string, isFolder: boolean): void;
  onCreate(path: string): void;
  draftPaths: Set<string>;
}

export function SearchScreen({ files, query, folder, settings, onSettings, onQueryChange, onOpen, onCreate, draftPaths }: Props) {
  const { showHidden } = settings;
  const [visibleCount, setVisibleCount] = useState(readVisibleRows);
  useLayoutEffect(() => {
    setVisibleCount(readVisibleRows());
    restoreScrollPosition();
    finishScrollRestore();
  }, [query, folder]);
  const term = query.trim().toLocaleLowerCase();
  const draftFiles: RepoEntry[] = [...draftPaths]
    .filter(path => !files.some(file => file.path === path))
    .map(path => ({ path, name: titleOf(path), type: 'blob', sha: '' }));
  const matches = term
    ? [...files, ...draftFiles].filter(file => file.type === 'blob' && isNote(file.path) && (showHidden || draftPaths.has(file.path) || !isHidden(file.path)) && file.name.toLocaleLowerCase().includes(term))
      .sort((left, right) => {
        const leftName = left.name.toLocaleLowerCase();
        const rightName = right.name.toLocaleLowerCase();
        const rank = (name: string) => name === term ? 0 : name.startsWith(term) ? 1 : 2;
        return rank(leftName) - rank(rightName) || left.name.localeCompare(right.name);
      })
    : [];

  return <main class="panel browse-panel">
    {query.trim() && <header class="screen-header"><div><div class="eyebrow">NOTES REPO</div><h1>Search notes</h1></div></header>}
    <label class="search-label">Find a note<input type="search" aria-label="Find a note" value={query} onInput={event => onQueryChange((event.currentTarget as HTMLInputElement).value)} /></label>
    <label class="hidden-toggle"><input type="checkbox" checked={showHidden} onChange={event => onSettings({ ...settings, showHidden: (event.currentTarget as HTMLInputElement).checked })} /> Show hidden files and folders</label>
    {query.trim() ? matches.length
      ? <>
        <ul class="file-list search-results">{matches.slice(0, visibleCount).map(file => {
          const name = file.name;
          const folder = folderOf(file.path) || 'Notes repo';
          return <li key={file.path}><a href={hrefForFile(file.path)} onClick={event => { event.preventDefault(); onOpen(file.path, false); }}><span class="file-icon" aria-hidden="true">▤</span><span class="search-result-label"><strong>{name}{draftPaths.has(file.path) && <small class="draft-label">Draft</small>}</strong><small>{folder}</small></span><span class="chevron" aria-hidden="true">›</span></a></li>;
        })}</ul>
        {matches.length > visibleCount && <button class="more-items" onClick={() => setVisibleCount(count => {
          const next = count + INITIAL_VISIBLE_ROWS;
          saveVisibleRows(next);
          return next;
        })}>Show more results</button>}
      </>
      : <><p class="empty-state">No matching notes.</p><button class="secondary-button" onClick={() => onCreate(folder)}>New note</button></>
      : <FolderScreen files={files} path={folder} settings={settings} onSettings={onSettings} onOpen={onOpen} onBack={path => routeTo('folder', path)} onCreate={onCreate} draftPaths={draftPaths} />}
  </main>;
}
