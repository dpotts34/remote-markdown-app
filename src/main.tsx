import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { getBlob, getRepository } from './github/api';
import { loadFileList, type NoteFile } from './files/file-list';
import { renderMarkdown } from './markdown/render';
import { readRoute, routeTo } from './routes/router';
import { FolderScreen } from './screens/folder';
import { NoteScreen } from './screens/note';
import { SetupScreen } from './screens/setup';
import './style.css';

interface SavedSettings { repo: string; token: string; branch: string }
const SETTINGS_KEY = 'remote-markdown-settings';

function readSettings(): SavedSettings | null {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    return saved ? JSON.parse(saved) as SavedSettings : null;
  } catch {
    return null;
  }
}

function splitRepo(value: string): [string, string] | null {
  const parts = value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '').split('/');
  return parts.length === 2 && parts.every(part => part.trim() && !part.includes('?') && !part.includes('#')) ? [parts[0], parts[1]] : null;
}

function App() {
  const [settings, setSettings] = useState<SavedSettings | null>(readSettings);
  const [repo, setRepo] = useState(() => readSettings()?.repo ?? '');
  const [token, setToken] = useState(() => readSettings()?.token ?? '');
  const [files, setFiles] = useState<NoteFile[]>([]);
  const [route, setRoute] = useState(readRoute);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [content, setContent] = useState('');
  const [loadingNote, setLoadingNote] = useState(false);
  const [noteError, setNoteError] = useState('');

  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    if (!settings) return;
    let active = true;
    const [owner, name] = settings.repo.split('/');
    setBusy(true);
    loadFileList(owner, name, settings.branch, settings.token)
      .then(items => { if (active) setFiles(items); })
      .catch(() => { if (active) { setError('Could not load the repository. Check your connection and access token.'); setSettings(null); location.hash = ''; } })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [settings]);

  useEffect(() => {
    if (route.screen !== 'note' || !settings) return;
    const file = files.find(item => item.type === 'blob' && item.path === route.path);
    if (!file) return;
    let active = true;
    const [owner, name] = settings.repo.split('/');
    setLoadingNote(true);
    setNoteError('');
    getBlob(owner, name, file.sha, settings.token)
      .then(text => { if (active) setContent(renderMarkdown(text)); })
      .catch(() => { if (active) setNoteError('This note could not be opened. Check your connection and access token.'); })
      .finally(() => { if (active) setLoadingNote(false); });
    return () => { active = false; };
  }, [route, files, settings]);

  async function connect() {
    setError('');
    const parsed = splitRepo(repo);
    if (!parsed || !token.trim()) { setError('Enter a repository as owner/name and an access token.'); return; }
    setBusy(true);
    try {
      const [owner, name] = parsed;
      const info = await getRepository(owner, name, token.trim());
      await loadFileList(owner, name, info.default_branch, token.trim());
      const next = { repo: `${owner}/${name}`, token: token.trim(), branch: info.default_branch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      setRepo(next.repo);
      setToken(next.token);
      setSettings(next);
      setError('');
      routeTo('folder');
    } catch {
      setError('Check the repository and access token, then try again.');
    } finally {
      setBusy(false);
    }
  }

  function openPath(path: string, isFolder: boolean) {
    routeTo(isFolder ? 'folder' : 'note', path);
  }

  if (!settings) {
    return <SetupScreen repo={repo} token={token} error={error} busy={busy} onRepo={setRepo} onToken={setToken} onSubmit={() => void connect()} />;
  }
  if (route.screen === 'setup') {
    routeTo('folder');
    return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  }
  if (busy && !files.length) return <main class="panel loading-panel"><p>Loading your notes…</p></main>;
  if (route.screen === 'note') {
    const title = route.path.slice(route.path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
    return <>{noteError ? <main class="panel"><p role="alert" class="error">{noteError}</p><button onClick={() => routeTo('folder', route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '')}>Back to folder</button></main> : loadingNote ? <main class="panel loading-panel"><p>Opening note…</p></main> : <NoteScreen title={title} content={content} onBack={() => routeTo('folder', route.path.includes('/') ? route.path.slice(0, route.path.lastIndexOf('/')) : '')} />}</>;
  }
  return <FolderScreen files={files} path={route.path} onOpen={openPath} onHome={() => { localStorage.removeItem(SETTINGS_KEY); setSettings(null); location.hash = ''; }} />;
}

render(<App />, document.getElementById('app')!);
