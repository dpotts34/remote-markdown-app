import { useEffect, useState } from 'preact/hooks';
import { loadFileList, type NoteFile } from '../files/file-list';
import type { SavedSettings } from '../session/settings';
import { FolderScreen } from './folder';

interface Props {
  settings: SavedSettings;
  path: string;
  onOpen(path: string, isFolder: boolean): void;
  onBack(path: string): void;
}

export function FileListScreen({ settings, path, onOpen, onBack }: Props) {
  const [files, setFiles] = useState<NoteFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setFiles(null);
    setFailed(false);
    const [owner, repo] = settings.repo.split('/');
    loadFileList(owner, repo, settings.branch, settings.token)
      .then(result => { if (active) setFiles(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [settings, attempt]);

  if (failed) {
    return <main class="panel loading-panel">
      <p role="alert" class="error">Could not load the file list. Check your connection and try again.</p>
      <button onClick={() => setAttempt(value => value + 1)}>Try again</button>
    </main>;
  }
  if (!files) return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  return <FolderScreen files={files} path={path} onOpen={onOpen} onBack={onBack} />;
}
