import { useEffect, useRef, useState } from 'preact/hooks';
import { getBlob } from '../github/api';
import { observeAttachments } from '../attachments/lazy-attachments';
import { isTextFile, type NoteFile } from '../files/file-list';
import { NotTextError } from '../files/text-content';
import { diagramEnricher } from '../markdown/diagram-enricher';
import { mathEnricher } from '../markdown/math-enricher';
import { renderPlainText } from '../markdown/plain-text';
import { renderMarkdownAsync } from '../markdown/render';
import { headingId } from '../markdown/heading-id';
import { finishScrollRestore, restoreScrollPosition } from '../routes/scroll';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  path: string;
  heading?: string;
  onBack(): void;
}

type State =
  | { path: string; status: 'loading' }
  | { path: string; status: 'ready'; content: string }
  | { path: string; status: 'missing' }
  | { path: string; status: 'unsupported' }
  | { path: string; status: 'error' };

export function NoteScreen({ settings, files, path, heading, onBack }: Props) {
  const [state, setState] = useState<State>({ path, status: 'loading' });
  const article = useRef<HTMLElement>(null);
  const attachmentCache = useRef(new Map<string, Promise<Blob>>());
  const noteCache = useRef(new Map<string, Promise<string>>());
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
          ? await renderMarkdownAsync(displayText, files, path, [mathEnricher, diagramEnricher])
          : renderPlainText(displayText);
        if (active) setState({ path, status: 'ready', content });
      } catch (error) {
        if (active) setState({ path, status: error instanceof NotTextError ? 'unsupported' : 'error' });
      }
    }
    void openNote();
    return () => { active = false; };
  }, [settings, files, path]);

  useEffect(() => {
    if (state.path !== path || state.status !== 'ready' || !article.current) return;
    return observeAttachments(article.current, {
      owner: settings.repo.split('/')[0],
      repo: settings.repo.split('/')[1],
      token: settings.token,
      files,
      currentPath: path,
      cache: attachmentCache.current,
      noteCache: noteCache.current,
    });
  }, [state, path, settings.repo, settings.token, files]);

  useEffect(() => {
    if (state.path !== path || state.status === 'loading') return;
    if (state.status === 'ready') {
      if (!restoreScrollPosition() && heading) {
        const id = heading.startsWith('^') ? heading.slice(1) : headingId(heading);
        article.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start' });
      }
    }
    finishScrollRestore();
  }, [state, path, heading]);

  if (state.path !== path || state.status === 'loading') return <main class="panel loading-panel"><p>Opening note…</p></main>;
  if (state.status === 'missing') return <main class="panel note-panel"><p role="alert" class="error">This note does not exist.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'unsupported') return <main class="panel note-panel"><p role="alert" class="error">This file can't be shown as text.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'error') return <main class="panel note-panel"><p role="alert" class="error">This note could not be opened. Check your connection and access token.</p><button onClick={onBack}>Back</button></main>;
  return <main class="panel note-panel">
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back">‹</button>
      <h1>{title}</h1>
    </header>
    <article ref={article} class="markdown-body" dangerouslySetInnerHTML={{ __html: state.content }} />
  </main>;
}
