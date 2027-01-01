import { useEffect, useState } from 'preact/hooks';
import { getAttachment } from '../github/api';
import type { NoteFile } from '../files/file-list';
import type { SavedSettings } from '../session/settings';

export function ImageScreen({ settings, files, path, onBack }: { settings: SavedSettings; files: NoteFile[]; path: string; onBack(): void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const title = path.slice(path.lastIndexOf('/') + 1);
  useEffect(() => {
    let active = true;
    let created = '';
    const file = files.find(item => item.type === 'blob' && item.path === path);
    if (!file) { setFailed(true); return; }
    const [owner, repo] = settings.repo.split('/');
    void getAttachment(owner, repo, file.sha, settings.token, imageType(path)).then(blob => {
      if (!active) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (created) URL.revokeObjectURL(created); };
  }, [settings, files, path]);
  return <main class="panel note-panel image-viewer"><header class="screen-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><h1>{title}</h1></header>{failed ? <p role="alert" class="error">Could not open image: {title}</p> : url ? <img src={url} alt={title} /> : <p>Opening image…</p>}</main>;
}
function imageType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'jpg') return 'image/jpeg';
  return `image/${extension}`;
}
