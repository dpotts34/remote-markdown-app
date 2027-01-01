export interface SavedSettings {
  repo: string;
  token: string;
  branch: string;
  showHidden: boolean;
  sort: 'name' | 'edited';
}

const SETTINGS_KEY = 'remote-markdown-settings';

export function readSettings(): SavedSettings | null {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (!saved) return null;
    const value = JSON.parse(saved) as Partial<SavedSettings>;
    if (typeof value.repo !== 'string' || typeof value.token !== 'string' || typeof value.branch !== 'string') return null;
    return { repo: value.repo, token: value.token, branch: value.branch, showHidden: value.showHidden === true, sort: value.sort === 'edited' ? 'edited' : 'name' };
  } catch {
    return null;
  }
}

export function saveSettings(settings: SavedSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function clearSettings(): void {
  localStorage.removeItem(SETTINGS_KEY);
}

export function parseRepo(value: string): [string, string] | null {
  const parts = value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '').split('/');
  return parts.length === 2 && parts.every(part => part.trim() && !part.includes('?') && !part.includes('#'))
    ? [parts[0], parts[1]]
    : null;
}
