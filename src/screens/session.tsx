import { useEffect, useState } from 'preact/hooks';
import { getRepository } from '../github/api';
import { loadFileList, type NoteFile } from '../files/file-list';
import { parseRepo, saveSettings, type SavedSettings } from '../session/settings';
import { SetupScreen } from './setup';

interface Props {
  initialRepo: string;
  initialToken: string;
  onConnected(settings: SavedSettings, files: NoteFile[]): void;
}

export function SessionScreen({ initialRepo, initialToken, onConnected }: Props) {
  const [repo, setRepo] = useState(initialRepo);
  const [token, setToken] = useState(initialToken);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const online = () => setOffline(false);
    const offlineEvent = () => setOffline(true);
    addEventListener('online', online);
    addEventListener('offline', offlineEvent);
    return () => {
      removeEventListener('online', online);
      removeEventListener('offline', offlineEvent);
    };
  }, []);

  async function connect() {
    setOffline(!navigator.onLine);
    setError('');
    const parsed = parseRepo(repo);
    if (!parsed || !token.trim()) {
      setError('Enter a repository as owner/name and an access token.');
      return;
    }
    setBusy(true);
    try {
      const [owner, name] = parsed;
      const info = await getRepository(owner, name, token.trim());
      const files = await loadFileList(owner, name, info.default_branch, token.trim());
      const settings = { repo: `${owner}/${name}`, token: token.trim(), branch: info.default_branch };
      saveSettings(settings);
      onConnected(settings, files);
    } catch {
      setError('Check the repository and access token, then try again.');
    } finally {
      setBusy(false);
    }
  }

  return <SetupScreen repo={repo} token={token} error={error} busy={busy} offline={offline} onRepo={setRepo} onToken={setToken} onSubmit={() => void connect()} onRetry={() => void connect()} />;
}
