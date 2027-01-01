import { useLayoutEffect, useState } from 'preact/hooks';
import { childrenOf, isHidden, type NoteFile } from '../files/file-list';
import { INITIAL_VISIBLE_ROWS, readVisibleRows, saveVisibleRows } from '../routes/list-depth';

interface Props {
  files: NoteFile[];
  path: string;
  showHidden: boolean;
  onOpen(path: string, isFolder: boolean): void;
  onBack(path: string): void;
  onCreate(path: string): void;
  draftPaths: Set<string>;
  refreshing: boolean;
  changed: boolean;
  refreshError: string;
  pullPrompt: string;
  refresh(): void;
}

export function FolderScreen({ files, path, showHidden, onOpen, onBack, onCreate, draftPaths, refreshing, changed, refreshError, pullPrompt, refresh }: Props) {
  const [visibleCount, setVisibleCount] = useState(readVisibleRows);
  useLayoutEffect(() => setVisibleCount(readVisibleRows()), [path, showHidden, files]);
  const drafts = [...draftPaths].filter(draftPath => !files.some(file => file.path === draftPath)).map(draftPath => ({
    path: draftPath, name: draftPath.slice(draftPath.lastIndexOf('/') + 1).replace(/\.md$/i, ''), type: 'blob' as const, sha: '',
  }));
  const visibleFiles = showHidden ? files : files.filter(file => !isHidden(file.path));
  const children = childrenOf([...visibleFiles, ...drafts], path, true);
  const crumbs = path ? path.split('/') : [];
  const parent = crumbs.slice(0, -1).join('/');
  return <>
    <header class="screen-header">
      {path && <button class="back-button" onClick={() => onBack(parent)} aria-label="Back to folder">‹</button>}
      <div><div class="eyebrow">NOTES REPOSITORY</div><h1>Folders</h1></div>
      <div class="refresh-controls">
        {changed && <button type="button" class="change-notice" onClick={refresh}>Changes available</button>}
        <button type="button" class="refresh-button" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </div>
    </header>
    {pullPrompt && <p role="status" class="pull-prompt">{pullPrompt}</p>}
    {refreshError && <p role="status" class="refresh-error">{refreshError}</p>}
    <nav class="breadcrumbs" aria-label="Folder path">
      <a href="#/folder/" onClick={(event) => { event.preventDefault(); onOpen('', true); }}>All notes</a>
      {crumbs.map((crumb, index) => {
        const target = crumbs.slice(0, index + 1).join('/');
        return <span key={target}><span aria-hidden="true"> / </span><a href={`#/folder/${encodeURIComponent(target)}`} onClick={(event) => { event.preventDefault(); onOpen(target, true); }}>{crumb}</a></span>;
      })}
    </nav>
    <div class="browse-tools"><button class="secondary-button" onClick={() => onCreate(path)}>New note</button></div>
    {children.length > visibleCount && <p class="small-note">Showing {visibleCount} of {children.length} items</p>}

    {children.length ? <ul class="file-list">{children.slice(0, visibleCount).map(item => <li key={item.path}>
      <a href={`#/${item.type === 'tree' ? 'folder' : 'note'}/${encodeURIComponent(item.path)}`} onClick={(event) => { event.preventDefault(); onOpen(item.path, item.type === 'tree'); }}>
        <span class="file-icon" aria-hidden="true">{item.type === 'tree' ? '▰' : '▤'}</span><span>{item.name}{draftPaths.has(item.path) && <small class="draft-label">Draft</small>}</span><span class="chevron" aria-hidden="true">›</span>
      </a>
    </li>)}</ul> : <p class="empty-state">This folder is empty.</p>}
    {children.length > visibleCount && <button class="more-items" onClick={() => setVisibleCount(count => {
      const next = count + INITIAL_VISIBLE_ROWS;
      saveVisibleRows(next);
      return next;
    })}>Show more items</button>}
    {children.length <= visibleCount && <p class="small-note">{children.length} {children.length === 1 ? 'item' : 'items'}</p>}
  </>;
}
