import { useEffect, useState } from 'preact/hooks';
import { imageMediaType } from '../files/file-kind';
import { getAttachment } from '../github/api';
import type { RepoEntry } from '../files/file-list';
import { FileLocation } from './folder-path';
import { HomeButton } from './home-button';
import type { SavedSettings } from '../session/settings';

export function ImageScreen({ settings, files, path, onBack }: { settings: SavedSettings; files: RepoEntry[]; path: string; onBack(): void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const title = path.slice(path.lastIndexOf('/') + 1);
  useEffect(() => {
    let active = true;
    let created = '';
    const file = files.find(item => item.type === 'blob' && item.path === path);
    if (!file) { setFailed(true); return; }
    void getAttachment(settings.repo, file.sha, settings.token, imageMediaType(path)).then(blob => {
      if (!active) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (created) URL.revokeObjectURL(created); };
  }, [settings, files, path]);
  return <main class="panel note-panel image-viewer"><header class="screen-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><HomeButton /><h1>{title}</h1></header><FileLocation path={path} />{failed ? <p role="alert" class="error">Could not open image: {title}</p> : url ? <img src={url} alt={title} /> : <p>Opening image…</p>}</main>;
}
