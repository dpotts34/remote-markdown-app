import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { loadFileList, type NoteFile } from './file-list';
import type { SavedSettings } from '../session/settings';

interface SharedFileList {
  files: NoteFile[];
  truncated: boolean;
  reload(): void;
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

  function reload() {
    setAttempt(value => value + 1);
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
    loadFileList(owner, repo, settings.branch, settings.token)
      .then(result => { if (active) { setFiles(result.files); setTruncated(result.truncated); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [settings.repo, settings.branch, settings.token, initialFiles, attempt]);

  if (failed) {
    return <main class="panel loading-panel">
      <p role="alert" class="error">Could not load the file list. Check your connection and try again.</p>
      <button onClick={reload}>Try again</button>
    </main>;
  }
  if (!files) return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  return <FileListContext.Provider value={{ files, truncated, reload }}>{children}</FileListContext.Provider>;
}

export function useRepositoryFileList(): SharedFileList {
  const fileList = useContext(FileListContext);
  if (!fileList) throw new Error('Repository file list is not available outside its provider.');
  return fileList;
}
