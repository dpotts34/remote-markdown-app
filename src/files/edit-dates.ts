import { useEffect, useState } from 'preact/hooks';
import { getLastCommitDates } from '../github/api';
import type { SavedSettings } from '../session/settings';
import type { RepoEntry } from './file-list';

// A file's version never changes its date, so each one is asked for once.
const dates = new Map<string, string>();

function key(repo: string, path: string, sha: string): string {
  return JSON.stringify([repo, path, sha]);
}

export function recordEdit(repo: string, path: string, sha: string): void {
  dates.set(key(repo, path, sha), new Date().toISOString());
}

/** When each file was last changed on GitHub. Files are left out while their date is unknown. */
export function useEditDates(settings: SavedSettings, files: RepoEntry[], refreshVersion: number): { dates: Map<string, string>; status: 'loading' | 'ready' | 'failed' } {
  const { repo, branch, token } = settings;
  const [failed, setFailed] = useState(false);
  const [, setLoaded] = useState(0);
  const known = new Map<string, string>();
  const missing: RepoEntry[] = [];
  for (const file of files) {
    const date = dates.get(key(repo, file.path, file.sha));
    if (date === undefined) missing.push(file);
    else known.set(file.path, date);
  }
  useEffect(() => {
    setFailed(false);
    if (!missing.length) return;
    let active = true;
    getLastCommitDates(repo, branch, missing.map(file => file.path), token).then(found => {
      missing.forEach((file, index) => dates.set(key(repo, file.path, file.sha), found[index]));
      if (active) setLoaded(count => count + 1);
    }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [repo, branch, token, missing.map(file => key(repo, file.path, file.sha)).join(), refreshVersion]);
  return { dates: known, status: !missing.length ? 'ready' : failed ? 'failed' : 'loading' };
}
