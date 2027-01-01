import { useEffect, useState } from 'preact/hooks';
import { getRepository } from '../github/api';
import { loadFileList, type LoadedFileList } from '../files/file-list';
import { parseRepo, readSettings, saveSettings, type SavedSettings } from '../session/settings';
import { failureMessage } from '../session/failures';
import { SetupScreen } from './setup';

interface Props {
  initialRepo: string;
  initialToken: string;
  onConnected(settings: SavedSettings, files: LoadedFileList | null): void;
  tokenOnly?: boolean;
  onCancel?(): void;
}

export function SessionScreen({ initialRepo, initialToken, onConnected, tokenOnly = false, onCancel }: Props) {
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
    if ((!tokenOnly && !parsed) || !token.trim()) {
      setError(tokenOnly ? 'Enter an access token.' : 'Enter a repository as owner/name and an access token.');
      return;
    }
    setBusy(true);
    try {
      const [owner, name] = tokenOnly ? parseRepo(initialRepo)! : parsed!;
      const info = await getRepository(owner, name, token.trim());
      const result = tokenOnly ? null : await loadFileList(owner, name, info.default_branch, token.trim());
      const current = readSettings();
      const settings: SavedSettings = tokenOnly && current
        ? { ...current, token: token.trim(), branch: info.default_branch }
        : { repo: `${owner}/${name}`, token: token.trim(), branch: info.default_branch, showHidden: current?.showHidden ?? false };
      saveSettings(settings);
      onConnected(settings, result);
    } catch (error) {
      setError(failureMessage(error, 'setup'));
    } finally {
      setBusy(false);
    }
  }

  return <SetupScreen repo={repo} token={token} error={error} busy={busy} offline={offline} onRepo={setRepo} onToken={setToken} onSubmit={() => void connect()} onRetry={() => void connect()} tokenOnly={tokenOnly} onCancel={onCancel} />;
}
