import { useLayoutEffect, useState } from 'preact/hooks';
import { folderOf, titleOf } from '../files/paths';
import { childrenOf, isHidden, type RepoEntry } from '../files/file-list';
import { INITIAL_VISIBLE_ROWS, readVisibleRows, saveVisibleRows } from '../routes/list-depth';
import { RefreshControls, RefreshMessages } from './refresh-controls';
import { hrefForFile, hrefForFolder } from '../routes/router';
import type { SavedSettings } from '../session/settings';
import { useRepositoryFileList } from '../files/repository-file-list';
import { useEditDates } from '../files/edit-dates';
import { FolderPath } from './folder-path';

interface Props {
  files: RepoEntry[];
  path: string;
  settings: SavedSettings;
  onSettings(settings: SavedSettings): void;
  onOpen(path: string, isFolder: boolean): void;
  onBack(path: string): void;
  onCreate(path: string): void;
  draftPaths: Set<string>;
}

function shortDate(value: string): string {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

export function FolderScreen({ files, path, settings, onSettings, onOpen, onBack, onCreate, draftPaths }: Props) {
  const { showHidden } = settings;
  const [visibleCount, setVisibleCount] = useState(readVisibleRows);
  useLayoutEffect(() => setVisibleCount(readVisibleRows()), [path, showHidden, files]);
  const drafts = [...draftPaths].filter(draftPath => !files.some(file => file.path === draftPath)).map(draftPath => ({
    path: draftPath, name: titleOf(draftPath), type: 'blob' as const, sha: '',
  }));
  const visibleFiles = showHidden ? files : files.filter(file => !isHidden(file.path));
  const byName = childrenOf([...visibleFiles, ...drafts], path, true);
  const byEdit = settings.sort === 'edited';
  const edits = useEditDates(settings, byEdit ? byName.filter(item => item.type !== 'tree' && item.sha) : [], useRepositoryFileList().refreshVersion);
  // A file without a date yet is a new draft or has just changed, so it belongs on top.
  const order = (item: RepoEntry) => edits.dates.get(item.path) ?? '9';
  const children = !byEdit || edits.status === 'failed' ? byName : [
    ...byName.filter(item => item.type === 'tree'),
    ...byName.filter(item => item.type !== 'tree').sort((left, right) => order(left) === order(right) ? 0 : order(left) < order(right) ? 1 : -1),
  ];
  const waiting = byEdit && edits.status === 'loading' && !edits.dates.size;
  return <>
    <header class="screen-header">
      {path && <button class="back-button" onClick={() => onBack(folderOf(path))} aria-label="Back to folder">‹</button>}
      <div><div class="eyebrow">NOTES REPO</div><h1>Folders</h1></div>
      <RefreshControls />
    </header>
    <RefreshMessages />
    <FolderPath path={path} label="Folder path" onOpen={target => onOpen(target, true)} />
    <div class="browse-tools">
      <label class="sort-control">Sort by<select value={settings.sort} onChange={event => onSettings({ ...settings, sort: event.currentTarget.value === 'edited' ? 'edited' : 'name' })}>
        <option value="name">Name</option>
        <option value="edited">Last edited</option>
      </select></label>
      <button class="secondary-button" onClick={() => onCreate(path)}>New note</button>
    </div>
    {byEdit && edits.status === 'failed' && <p role="status" class="small-note">Could not get the edit dates from GitHub, so these are sorted by name.</p>}
    {!waiting && children.length > visibleCount && <p class="small-note">Showing {visibleCount} of {children.length} items</p>}

    {waiting ? <p role="status" class="empty-state">Getting edit dates…</p> : children.length ? <ul class="file-list">{children.slice(0, visibleCount).map(item => <li key={item.path}>
      <a href={item.type === 'tree' ? hrefForFolder(item.path) : hrefForFile(item.path)} onClick={(event) => { event.preventDefault(); onOpen(item.path, item.type === 'tree'); }}>
        <span class="file-icon" aria-hidden="true">{item.type === 'tree' ? '▰' : '▤'}</span><span>{item.name}{draftPaths.has(item.path) && <small class="draft-label">Draft</small>}</span>{byEdit && edits.dates.get(item.path) && <time class="edit-date" dateTime={edits.dates.get(item.path)}>{shortDate(edits.dates.get(item.path)!)}</time>}<span class="chevron" aria-hidden="true">›</span>
      </a>
    </li>)}</ul> : <p class="empty-state">This folder is empty.</p>}
    {!waiting && children.length > visibleCount && <button class="more-items" onClick={() => setVisibleCount(count => {
      const next = count + INITIAL_VISIBLE_ROWS;
      saveVisibleRows(next);
      return next;
    })}>Show more items</button>}
    {!waiting && children.length <= visibleCount && <p class="small-note">{children.length} {children.length === 1 ? 'item' : 'items'}</p>}
  </>;
}
