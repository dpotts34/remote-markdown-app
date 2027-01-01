import { useLayoutEffect, useState } from 'preact/hooks';
import { isHidden, type NoteFile } from '../files/file-list';
import { FolderScreen } from './folder';
import { routeTo } from '../routes/router';
import { INITIAL_VISIBLE_ROWS, readVisibleRows, saveVisibleRows } from '../routes/list-depth';
import { finishScrollRestore, restoreScrollPosition } from '../routes/scroll';


interface Props {
  files: NoteFile[];
  query: string;
  folder: string;
  showHidden: boolean;
  onHiddenChange(showHidden: boolean): void;
  onQueryChange(query: string): void;
  onOpen(path: string, isFolder: boolean): void;
  onCreate(path: string): void;
  draftPaths: Set<string>;
  refreshing: boolean;
  changed: boolean;
  refreshError: string;
  pullPrompt: string;
  refresh(): void;
}

export function SearchScreen({ files, query, folder, showHidden, onHiddenChange, onQueryChange, onOpen, onCreate, draftPaths, refreshing, changed, refreshError, pullPrompt, refresh }: Props) {
  const [visibleCount, setVisibleCount] = useState(readVisibleRows);
  useLayoutEffect(() => {
    setVisibleCount(readVisibleRows());
    restoreScrollPosition();
    finishScrollRestore();
  }, [query, folder]);
  const term = query.trim().toLocaleLowerCase();
  const draftFiles: NoteFile[] = [...draftPaths]
    .filter(path => !files.some(file => file.path === path))
    .map(path => ({ path, name: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''), type: 'blob', sha: '' }));
  const matches = term
    ? [...files, ...draftFiles].filter(file => file.type === 'blob' && file.path.toLowerCase().endsWith('.md') && (showHidden || draftPaths.has(file.path) || !isHidden(file.path)) && file.name.toLocaleLowerCase().includes(term))
      .sort((left, right) => {
        const leftName = left.name.toLocaleLowerCase();
        const rightName = right.name.toLocaleLowerCase();
        const rank = (name: string) => name === term ? 0 : name.startsWith(term) ? 1 : 2;
        return rank(leftName) - rank(rightName) || left.name.localeCompare(right.name);
      })
    : [];

  return <main class="panel browse-panel">
    {query.trim() && <header class="screen-header"><div><div class="eyebrow">NOTES REPOSITORY</div><h1>Search notes</h1></div></header>}
    <label class="search-label">Find a note<input type="search" aria-label="Find a note" value={query} onInput={event => onQueryChange((event.currentTarget as HTMLInputElement).value)} /></label>
    <label class="hidden-toggle search-hidden-toggle"><input type="checkbox" checked={showHidden} onChange={event => onHiddenChange((event.currentTarget as HTMLInputElement).checked)} /> Show hidden files and folders</label>
    {query.trim() ? matches.length
      ? <>
        <ul class="file-list search-results">{matches.slice(0, visibleCount).map(file => {
          const name = file.name;
          const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : 'Notes repository';
          return <li key={file.path}><a href={`#/note/${encodeURIComponent(file.path)}`} onClick={event => { event.preventDefault(); onOpen(file.path, false); }}><span class="file-icon" aria-hidden="true">▤</span><span class="search-result-label"><strong>{name}{draftPaths.has(file.path) && <small class="draft-label">Draft</small>}</strong><small>{folder}</small></span><span class="chevron" aria-hidden="true">›</span></a></li>;
        })}</ul>
        {matches.length > visibleCount && <button class="more-items" onClick={() => setVisibleCount(count => {
          const next = count + INITIAL_VISIBLE_ROWS;
          saveVisibleRows(next);
          return next;
        })}>Show more results</button>}
      </>
      : <><p class="empty-state">No matching notes.</p><button class="secondary-button" onClick={() => onCreate(folder)}>New note</button></>
      : <FolderScreen files={files} path={folder} showHidden={showHidden} onOpen={onOpen} onBack={path => routeTo('folder', path)} onCreate={onCreate} draftPaths={draftPaths} refreshing={refreshing} changed={changed} refreshError={refreshError} pullPrompt={pullPrompt} refresh={refresh} />}
  </main>;
}
