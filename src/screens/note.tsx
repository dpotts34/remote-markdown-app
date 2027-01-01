import { useEffect, useState } from 'preact/hooks';
import { getBlob } from '../github/api';
import { isTextFile, type NoteFile } from '../files/file-list';
import { renderMarkdown } from '../markdown/render';
import { renderPlainText } from '../markdown/plain-text';
import { NotTextError } from '../files/text-content';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  path: string;
  onBack(): void;
}

type State =
  | { path: string; status: 'loading' }
  | { path: string; status: 'ready'; content: string }
  | { path: string; status: 'missing' }
  | { path: string; status: 'unsupported' }
  | { path: string; status: 'error' };

export function NoteScreen({ settings, files, path, onBack }: Props) {
  const [state, setState] = useState<State>({ path, status: 'loading' });
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');

  useEffect(() => {
    let active = true;
    setState({ path, status: 'loading' });
    const [owner, repo] = settings.repo.split('/');
    async function openNote() {
      try {
        const file = files.find(item => item.type === 'blob' && item.path === path && (path.toLowerCase().endsWith('.md') || isTextFile(path)));
        if (!file) {
          if (active) setState({ path, status: 'missing' });
          return;
        }
        const markdown = await getBlob(owner, repo, file.sha, settings.token);
        const displayText = markdown.startsWith('\uFEFF') ? markdown.slice(1) : markdown;
        const content = path.toLowerCase().endsWith('.md')
          ? renderMarkdown(displayText)
          : renderPlainText(displayText);
        if (active) setState({ path, status: 'ready', content });
      } catch (error) {
        if (active) setState({ path, status: error instanceof NotTextError ? 'unsupported' : 'error' });
      }
    }
    void openNote();
    return () => { active = false; };
  }, [settings, files, path]);

  if (state.path !== path || state.status === 'loading') return <main class="panel loading-panel"><p>Opening note…</p></main>;
  if (state.status === 'missing') return <main class="panel note-panel"><p role="alert" class="error">This note does not exist.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'unsupported') return <main class="panel note-panel"><p role="alert" class="error">This file can't be shown as text.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'error') return <main class="panel note-panel"><p role="alert" class="error">This note could not be opened. Check your connection and access token.</p><button onClick={onBack}>Back</button></main>;
  return <main class="panel note-panel">
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back">‹</button>
      <h1>{title}</h1>
    </header>
    <article class="markdown-body" dangerouslySetInnerHTML={{ __html: state.content }} />
  </main>;
}
