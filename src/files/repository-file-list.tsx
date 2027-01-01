import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { loadFileList, type NoteFile } from './file-list';
import type { SavedSettings } from '../session/settings';

interface SharedFileList {
  files: NoteFile[];
  truncated: boolean;
  reload(): void;
  updateSha(path: string, sha: string): void;
  addFile(path: string, sha: string): void;
}

const FileListContext = createContext<SharedFileList | null>(null);

interface Props {
  settings: SavedSettings;
  initialFiles: { files: NoteFile[]; truncated: boolean } | null;
  children: ComponentChildren;
}

export function RepositoryFileList({ settings, initialFiles, children }: Props) {
  const [files, setFiles] = useState<NoteFile[] | null>(initialFiles?.files ?? null);
  const [truncated, setTruncated] = useState(initialFiles?.truncated ?? false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const currentSettings = useRef(settings);
  currentSettings.current = settings;

  function reload() {
    setAttempt(value => value + 1);
  }

  function updateSha(path: string, sha: string) {
    setFiles(current => current?.map(file => file.path === path ? { ...file, sha } : file) ?? current);
  }

  function addFile(path: string, sha: string) {
    setFiles(current => {
      if (!current) return current;
      const existing = current.findIndex(file => file.path === path);
      if (existing >= 0) return current.map((file, index) => index === existing ? { ...file, sha } : file);
      return [...current, { path, sha, type: 'blob', name: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '') }];
    });
  }

  useEffect(() => {
    if (initialFiles && attempt === 0) {
      setFiles(initialFiles.files);
      setTruncated(initialFiles.truncated);
      setFailed(false);
      return;
    }
    let active = true;
    setFiles(null);
    setFailed(false);
    const [owner, repo] = settings.repo.split('/');
    const { branch, token } = currentSettings.current;
    loadFileList(owner, repo, branch, token)
      .then(result => { if (active) { setFiles(result.files); setTruncated(result.truncated); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [settings.repo, settings.branch, initialFiles, attempt]);

  useEffect(() => {
    if (!failed) return;
    addEventListener('remote-markdown-online', reload);
    addEventListener('online', reload);
    return () => {
      removeEventListener('remote-markdown-online', reload);
      removeEventListener('online', reload);
    };
  }, [failed]);

  if (failed) {
    return <>
      <main class="panel loading-panel">
        <p role="alert" class="error">Could not load the file list. Saved drafts may still be available.</p>
        <button onClick={reload}>Try again</button>
      </main>
      <FileListContext.Provider value={{ files: [], truncated: false, reload, updateSha, addFile }}>{children}</FileListContext.Provider>
    </>;
  }
  if (!files) return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  return <FileListContext.Provider value={{ files, truncated, reload, updateSha, addFile }}>{children}</FileListContext.Provider>;
}

export function useRepositoryFileList(): SharedFileList {
  const fileList = useContext(FileListContext);
  if (!fileList) throw new Error('Repository file list is not available outside its provider.');
  return fileList;
}
