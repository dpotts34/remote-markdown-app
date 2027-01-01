import { useEffect, useRef, useState } from 'preact/hooks';
import { getBlob, getFile, GitHubError, putFile } from '../github/api';
import type { NoteFile } from '../files/file-list';
import { readDraft, removeDraft, restoreLineEndings, type NoteDraft, writeDraft } from '../edit/drafts';
import { renderMarkdown } from '../markdown/render';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  path: string;
  onBack(): void;
  onSaved(path: string, sha: string): void;
}

type State =
  | { path: string; status: 'loading' }
  | { path: string; status: 'ready'; text: string; sha: string; draft: NoteDraft | null }
  | { path: string; status: 'missing' }
  | { path: string; status: 'error'; invalidUtf8: boolean };

export function NoteScreen({ settings, files, path, onBack, onSaved }: Props) {
  const [state, setState] = useState<State>({ path, status: 'loading' });
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const saveLock = useRef(false);
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const plainText = (text: string) => text.startsWith('\uFEFF') ? text.slice(1) : text;

  useEffect(() => {
    let active = true;
    setState({ path, status: 'loading' });
    const [owner, repo] = settings.repo.split('/');
    async function openNote() {
      try {
        const file = files.find(item => item.type === 'blob' && item.path === path);
        if (!file) {
          if (active) setState({ path, status: 'missing' });
          return;
        }
        const text = await getBlob(owner, repo, file.sha, settings.token);
        if (active) setState({ path, status: 'ready', text, sha: file.sha, draft: readDraft(path) });
      } catch (error) {
        if (active) setState({ path, status: 'error', invalidUtf8: error instanceof Error && error.message.toLowerCase().includes('utf-8') });
      }
    }
    void openNote();
    return () => { active = false; };
  }, [settings, path]);

  function persist(text: string, baseText: string, sha: string) {
    const draft = { path, text, baseText, sha };
    const stored = writeDraft(draft);
    setStorageError(!stored);
    if (state.status === 'ready') setState({ ...state, draft });
  }

  async function save() {
    if (state.status !== 'ready' || saveLock.current) return;
    const draftText = state.draft?.text ?? plainText(state.text);
    const baseText = state.draft?.baseText ?? state.text;
    const sha = state.draft?.sha ?? state.sha;
    if (draftText === plainText(baseText)) {
      removeDraft(path);
      setState({ ...state, draft: null });
      setEditing(false);
      setMessage('No changes to save.');
      return;
    }
    const serialized = restoreLineEndings(baseText, draftText);
    saveLock.current = true;
    setSaving(true);
    setMessage('Saving…');
    try {
      const [owner, repo] = settings.repo.split('/');
      let savedSha: string;
      try {
        savedSha = (await putFile(owner, repo, path, settings.token, sha, serialized)).content.sha;
      } catch (error) {
        if (!(error instanceof GitHubError) || error.status !== 409) throw error;
        const current = await getFile(owner, repo, path, settings.token);
        if (current.text !== serialized) throw error;
        savedSha = current.sha;
      }
      const currentText = document.querySelector<HTMLTextAreaElement>('[aria-label="Note text"]')?.value ?? draftText;
      onSaved(path, savedSha);
      if (currentText === draftText) {
        removeDraft(path);
        setState({ path, status: 'ready', text: serialized, sha: savedSha, draft: null });
        setEditing(false);
      } else {
        const nextDraft = { path, text: currentText, baseText: serialized, sha: savedSha };
        const stored = writeDraft(nextDraft);
        setStorageError(!stored);
        setState({ path, status: 'ready', text: serialized, sha: savedSha, draft: stored ? nextDraft : null });
      }
      setMessage('Saved.');
    } catch (error) {
      if (error instanceof GitHubError && error.status === 409) setMessage('This note changed on GitHub. Your draft is kept; open the note again before retrying.');
      else if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) setMessage('GitHub did not allow this save. Check that your token has Contents write access. Your draft is kept.');
      else setMessage('Could not save. Check your connection and try again. Your draft is kept.');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  function discard() {
    removeDraft(path);
    setStorageError(false);
    if (state.status === 'ready') setState({ ...state, draft: null });
    setEditing(false);
    setMessage('Draft discarded.');
  }

  if (state.path !== path || state.status === 'loading') return <main class="panel loading-panel"><p>Opening note…</p></main>;
  if (state.status === 'missing') return <main class="panel note-panel"><p role="alert" class="error">This note does not exist.</p><button onClick={onBack}>Back to folder</button></main>;
  if (state.status === 'error') return <main class="panel note-panel"><p role="alert" class="error">{state.invalidUtf8 ? 'This file is not valid UTF-8 and cannot be edited.' : 'This note could not be opened. Check your connection and access token.'}</p><button onClick={onBack}>Back to folder</button></main>;
  const text = state.draft?.text ?? plainText(state.text);
  return <main class="panel note-panel">
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back to folder">‹</button>
      <h1>{title}</h1>
    </header>
    {state.draft && !editing && <p class="draft-indicator">This note has an unsaved draft.</p>}
    {editing ? <>
      <label class="editor-label" for="note-text">Note text</label>
      <textarea id="note-text" aria-label="Note text" value={text} onInput={(event) => persist((event.currentTarget as HTMLTextAreaElement).value, state.draft?.baseText ?? state.text, state.draft?.sha ?? state.sha)} />
      {storageError && <p role="alert" class="error">Could not keep this draft on your phone. Free storage space or check browser storage settings.</p>}
      {message && <p role="status">{message}</p>}
      <div class="edit-actions">
        <button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        {state.draft && <button class="secondary-button" onClick={discard} disabled={saving}>Discard draft</button>}
      </div>
    </> : <>
      <div class="note-actions"><button onClick={() => { setEditing(true); setMessage(''); }} disabled={saving}>Edit</button>{state.draft && <button class="secondary-button" onClick={discard}>Discard draft</button>}</div>
      {message && <p role="status">{message}</p>}
      <article class="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(state.text) }} />
    </>}
  </main>;
}
