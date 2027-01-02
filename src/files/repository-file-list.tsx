import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { recordEdit } from './edit-dates';
import { titleOf } from './paths';
import { loadFileList, type RepoEntry } from './file-list';
import { checkForChanges, type ChangeCheck } from './change-checker';
import { usePullRefresh } from './pull-refresh';
import { failureMessage } from '../session/failures';
import type { UpdateFileSha } from '../edit/save';
import type { SavedSettings } from '../session/settings';

interface SharedFileList {
  files: RepoEntry[];
  /** False while the list hasn't loaded, when `files` says nothing about what exists. */
  loaded: boolean;
  truncated: boolean;
  refreshVersion: number;
  refreshing: boolean;
  changed: boolean;
  refreshError: string;
  refresh(): void;
  recordSave: UpdateFileSha;
  /** Resolves to the list as it is on GitHub now. */
  currentFiles(): Promise<RepoEntry[]>;
}

const FileListContext = createContext<SharedFileList | null>(null);

interface Props {
  settings: SavedSettings;
  initialFiles: { files: RepoEntry[]; truncated: boolean; commitSha: string; etag: string | null } | null;
  retrySignal: number;
  children: ComponentChildren;
}

export function RepositoryFileList({ settings, initialFiles, retrySignal, children }: Props) {
  const [files, setFiles] = useState<RepoEntry[] | null>(initialFiles?.files ?? null);
  const [truncated, setTruncated] = useState(initialFiles?.truncated ?? false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [refreshResult, setRefreshResult] = useState('');
  const [changed, setChanged] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const known = useRef<ChangeCheck | null>(initialFiles ? { commitSha: initialFiles.commitSha, etag: initialFiles.etag } : null);
  const checking = useRef(false);
  const refreshingRef = useRef(false);
  const currentSettingsRef = useRef(settings);
  currentSettingsRef.current = settings;

  function reload() {
    setAttempt(value => value + 1);
  }

  async function refresh() {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setRefreshResult('');
    const shownCommit = known.current?.commitSha;
    const currentSettings = currentSettingsRef.current;
    try {
      let commitAtRequest = known.current?.commitSha;
      let result = await loadFileList(currentSettings.repo, currentSettings.branch, currentSettings.token);
      while (known.current?.commitSha !== commitAtRequest) {
        commitAtRequest = known.current?.commitSha;
        const latestSettings = currentSettingsRef.current;
        result = await loadFileList(latestSettings.repo, latestSettings.branch, latestSettings.token);
      }
      setFiles(result.files);
      setTruncated(result.truncated);
      known.current = { commitSha: result.commitSha, etag: result.etag };
      setRefreshResult(changed || result.commitSha !== shownCommit ? 'Updated with the latest changes' : 'Already up to date');
      setChanged(false);
      setRefreshError('');
      setRefreshVersion(version => version + 1);
    } catch (error) {
      setRefreshError(failureMessage(error, 'list'));
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }

  const recordSave: UpdateFileSha = (path, sha, commit) => {
    if (commit) recordEdit(settings.repo, path, sha);
    setFiles(current => {
      if (!current) return current;
      const existing = current.findIndex(file => file.path === path);
      if (existing >= 0) return current.map((file, index) => index === existing ? { ...file, sha } : file);
      return [...current, { path, sha, type: 'blob', name: titleOf(path) }];
    });
    if (commit && known.current?.commitSha === commit.parentSha) {
      known.current = { ...known.current, commitSha: commit.sha };
    } else if (commit) setChanged(true);
  };

  const pullPrompt = usePullRefresh(refresh, files !== null);
  useEffect(() => {
    if (!refreshResult) return;
    const timer = setTimeout(() => setRefreshResult(''), 3_000);
    return () => clearTimeout(timer);
  }, [refreshResult]);

  async function currentFiles(): Promise<RepoEntry[]> {
    const { repo, branch, token } = currentSettingsRef.current;
    const shown = known.current;
    if (files && shown && (await checkForChanges(repo, branch, token, shown))?.commitSha === shown.commitSha) return files;
    return (await loadFileList(repo, branch, token)).files;
  }

  useEffect(() => { if (failed) reload(); }, [retrySignal]);

  useEffect(() => {
    if (initialFiles && attempt === 0) return;
    let active = true;
    setFailed('');
    const { branch, token } = currentSettingsRef.current;
    loadFileList(settings.repo, branch, token)
      .then(result => {
        if (active) {
          setFiles(result.files);
          setTruncated(result.truncated);
          known.current = { commitSha: result.commitSha, etag: result.etag };
        }
      })
      .catch(error => { if (active) setFailed(failureMessage(error, 'list')); });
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

  useEffect(() => {
    if (!files || !known.current) return;
    let active = true;
    const check = async () => {
      if (!active || document.visibilityState !== 'visible' || checking.current) return;
      checking.current = true;
      try {
        const requested = known.current;
        if (!requested) return;
        const latestSettings = currentSettingsRef.current;
        const result = await checkForChanges(latestSettings.repo, latestSettings.branch, latestSettings.token, requested);
        if (active && result) {
          const current = known.current;
          if (current?.commitSha !== requested.commitSha) {
            if (result.commitSha === requested.commitSha) return;
            if (result.commitSha === current?.commitSha) return;
            setChanged(true);
            known.current = result;
            return;
          }
          known.current = result;
          if (result.commitSha !== requested.commitSha) setChanged(true);
        }
      } catch {
        // Offline and rate-limit failures remain silent.
      } finally {
        checking.current = false;
      }
    };
    void check();
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void check(); }, 60_000);
    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [settings.repo, settings.branch, settings.token, files !== null]);

  const value: SharedFileList = {
    files: files ?? [], loaded: files !== null, truncated, refreshVersion, refreshing, changed, refreshError, refresh, recordSave, currentFiles,
  };
  if (failed) {
    return <>
      <main class="panel loading-panel">
        <p role="alert" class="error">{failed}</p>
        <button onClick={reload}>Try again</button>
      </main>
      <FileListContext.Provider value={value}>{children}</FileListContext.Provider>
    </>;
  }
  if (!files) return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  const progress = refreshing ? 'Refreshing…' : pullPrompt || refreshResult;
  return <FileListContext.Provider value={value}>
    <div aria-live="polite" class="refresh-progress">{progress && <span class={refreshing ? 'is-refreshing' : undefined}>{progress}</span>}</div>
    {children}
  </FileListContext.Provider>;
}

export function useRepositoryFileList(): SharedFileList {
  const fileList = useContext(FileListContext);
  if (!fileList) throw new Error('Repository file list is not available outside its provider.');
  return fileList;
}
