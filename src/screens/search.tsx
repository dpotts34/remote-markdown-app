import { useEffect, useState } from 'preact/hooks';
import { isHidden, type NoteFile } from '../files/file-list';
import { FolderScreen } from './folder';
import { routeTo } from '../routes/router';


interface Props {
  files: NoteFile[];
  query: string;
  folder: string;
  showHidden: boolean;
  onHiddenChange(showHidden: boolean): void;
  onOpen(path: string, isFolder: boolean): void;
}

export function SearchScreen({ files, query: initialQuery, folder, showHidden, onHiddenChange, onOpen }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [visibleCount, setVisibleCount] = useState(100);
  useEffect(() => setVisibleCount(100), [query]);
  const matches = query.trim()
    ? files.filter(file => file.type === 'blob' && file.path.toLowerCase().endsWith('.md') && (showHidden || !isHidden(file.path)) && file.path.slice(file.path.lastIndexOf('/') + 1, -3).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    : [];

  return <main class="panel browse-panel">
    {query.trim() && <header class="screen-header"><div><div class="eyebrow">NOTES REPOSITORY</div><h1>Search notes</h1></div></header>}
    <label class="hidden-toggle search-hidden-toggle"><input type="checkbox" checked={showHidden} onChange={event => onHiddenChange((event.currentTarget as HTMLInputElement).checked)} /> Show hidden folders</label>
    <label class="search-label">Find a note<input type="search" aria-label="Find a note" value={query} onInput={event => {
      const next = (event.currentTarget as HTMLInputElement).value;
      setQuery(next);
      routeTo('search', next);
    }} /></label>
    {query.trim() ? matches.length
      ? <>
        {matches.length > visibleCount && <button class="more-items" onClick={() => setVisibleCount(count => count + 100)}>Show more results</button>}
        <ul class="file-list search-results">{matches.slice(0, visibleCount).map(file => {
          const name = file.path.slice(file.path.lastIndexOf('/') + 1).replace(/\\.md$/i, '');
          const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : 'Notes repository';
          return <li key={file.path}><a href={`#/note/${encodeURIComponent(file.path)}`} onClick={event => { event.preventDefault(); onOpen(file.path, false); }}><span class="file-icon" aria-hidden="true">▤</span><span class="search-result-label"><strong>{name}</strong><small>{folder}</small></span><span class="chevron" aria-hidden="true">›</span></a></li>;
        })}</ul>
      </>
      : <p class="empty-state">No matching notes.</p>
      : <FolderScreen files={files} path={folder} showHidden={showHidden} onOpen={onOpen} onBack={path => routeTo('folder', path)} />}
  </main>;
}
