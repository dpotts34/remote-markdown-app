import { isNote } from '../files/file-kind';
import { folderOf, titleOf } from '../files/paths';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { isHidden, type RepoEntry } from '../files/file-list';
import type { SavedSettings } from '../session/settings';
import { FolderScreen } from './folder';
import { hrefForFile, readSearchEverywhere, routeTo, saveSearchEverywhere } from '../routes/router';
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
  onSignOut(): void;
  draftPaths: Set<string>;
}

export function SearchScreen({ files, query, folder, settings, onSettings, onQueryChange, onOpen, onCreate, onSignOut, draftPaths }: Props) {
  const { showHidden } = settings;
  const [visibleCount, setVisibleCount] = useState(readVisibleRows);
  useLayoutEffect(() => {
    setVisibleCount(readVisibleRows());
    restoreScrollPosition();
    finishScrollRestore();
  }, [query, folder]);
  const searchInput = useRef<HTMLInputElement>(null);
  const [, redraw] = useState(0);
  const everywhere = !folder || readSearchEverywhere();
  const folderName = folder.slice(folder.lastIndexOf('/') + 1);
  const term = query.trim().toLocaleLowerCase();
  const draftFiles: RepoEntry[] = [...draftPaths]
    .filter(path => !files.some(file => file.path === path))
    .map(path => ({ path, name: titleOf(path), type: 'blob', sha: '' }));
  const allMatches = term
    ? [...files, ...draftFiles].filter(file => file.type === 'blob' && isNote(file.path) && (showHidden || draftPaths.has(file.path) || !isHidden(file.path)) && file.name.toLocaleLowerCase().includes(term))
      .sort((left, right) => {
        const leftName = left.name.toLocaleLowerCase();
        const rightName = right.name.toLocaleLowerCase();
        const rank = (name: string) => name === term ? 0 : name.startsWith(term) ? 1 : 2;
        return rank(leftName) - rank(rightName) || left.name.localeCompare(right.name);
      })
    : [];
  const folderMatches = folder ? allMatches.filter(file => file.path.startsWith(`${folder}/`)) : allMatches;
  const matches = everywhere ? allMatches : folderMatches;

  function searchEverywhere(value: boolean) {
    saveSearchEverywhere(value);
    setVisibleCount(INITIAL_VISIBLE_ROWS);
    redraw(count => count + 1);
  }

  return <main class="panel browse-panel">
    {query.trim() && <header class="screen-header"><div><div class="eyebrow">NOTES REPO</div><h1>Search notes</h1></div></header>}
    <label class="search-label" for="note-search">{everywhere ? 'Find a note' : `Find a note in ${folderName}`}</label>
    <div class="search-field">
      <input ref={searchInput} id="note-search" type="search" value={query} onInput={event => onQueryChange((event.currentTarget as HTMLInputElement).value)} />
      {query && <button type="button" aria-label="Clear search" onClick={() => {
        searchInput.current?.focus();
        onQueryChange('');
      }}>×</button>}
    </div>
    <div class="list-options">
      <label class="hidden-toggle"><input type="checkbox" checked={showHidden} onChange={event => onSettings({ ...settings, showHidden: (event.currentTarget as HTMLInputElement).checked })} /> Show hidden files and folders</label>
      {!term && <button type="button" class="sign-out-button" onClick={onSignOut}>Sign out</button>}
    </div>
    {term && folder && <div class="search-scope" role="group" aria-label="Where to search">
      <button type="button" aria-pressed={!everywhere} onClick={() => searchEverywhere(false)}>{folderName} ({folderMatches.length})</button>
      <button type="button" aria-pressed={everywhere} onClick={() => searchEverywhere(true)}>Everywhere ({allMatches.length})</button>
    </div>}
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
      : <><p class="empty-state">{everywhere ? 'No matching notes.' : `No matching notes in ${folderName}.`}</p><button class="secondary-button" onClick={() => onCreate(folder)}>New note</button></>
      : <FolderScreen files={files} path={folder} settings={settings} onSettings={onSettings} onOpen={onOpen} onBack={path => routeTo('folder', path)} onCreate={onCreate} draftPaths={draftPaths} />}
  </main>;
}
