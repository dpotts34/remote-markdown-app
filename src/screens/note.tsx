import { useEffect, useState } from 'preact/hooks';
import { getBlob, GitHubError } from '../github/api';
import type { NoteFile } from '../files/file-list';
import { readDraft, removeDraft, writeDraft, type NoteDraft } from '../edit/drafts';
import { saveDraft } from '../edit/save';
import { renderMarkdown } from '../markdown/render';
import { NotTextError } from '../files/text-content';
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
  | { path: string; status: 'ready'; text: string; sha: string; draft: NoteDraft | null; message: string }
  | { path: string; status: 'missing' }
  | { path: string; status: 'unsupported' }
  | { path: string; status: 'error'; message: string };

export function NoteScreen({ settings, files, path, onBack, onSaved }: Props) {
  const [state, setState] = useState<State>({ path, status: 'loading' });
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  useEffect(() => {
    const viewport = window.visualViewport;
    const updateHeight = () => document.documentElement.style.setProperty('--visible-height', `${viewport?.height ?? window.innerHeight}px`);
    updateHeight();
    viewport?.addEventListener('resize', updateHeight);
    window.addEventListener('resize', updateHeight);
    return () => {
      viewport?.removeEventListener('resize', updateHeight);
      window.removeEventListener('resize', updateHeight);
    };
  }, []);

  const plainText = (text: string) => text.startsWith('\uFEFF') ? text.slice(1) : text;

  useEffect(() => {
    let active = true;
    setState({ path, status: 'loading' });
    const [owner, repo] = settings.repo.split('/');
    async function openNote() {
      const draft = readDraft(settings.repo, path);
      const file = files.find(item => item.type === 'blob' && item.path === path);
      if (!file) {
        if (active && draft) setState({ path, status: 'ready', text: draft.baseText, sha: draft.sha, draft, message: 'This note is unavailable from GitHub. Your draft is safe on this device.' });
        else if (active) setState({ path, status: 'missing' });
        return;
      }
      try {
        const text = await getBlob(owner, repo, file.sha, settings.token);
        if (active) setState({ path, status: 'ready', text, sha: file.sha, draft, message: draft ? 'This note has an unsaved draft.' : '' });
      } catch (error) {
        if (!active) return;
        if (draft) {
          const missing = error instanceof GitHubError && error.status === 404;
          setState({ path, status: 'ready', text: draft.baseText, sha: draft.sha, draft, message: missing
            ? 'This note is no longer available on GitHub. Your draft is safe on this device.'
            : 'Could not load the latest note. Your draft is safe on this device.' });
        } else if (error instanceof NotTextError) setState({ path, status: 'unsupported' });
        else if (error instanceof GitHubError && error.status === 404) setState({ path, status: 'missing' });
        else setState({ path, status: 'error', message: 'This note could not be opened. Check your connection and access token.' });
      }
    }
    void openNote();
    return () => { active = false; };
  }, [settings, path]);

  function persist(text: string) {
    if (state.status !== 'ready') return;
    const latest = readDraft(settings.repo, path);
    const draft: NoteDraft = latest
      ? { ...latest, text }
      : { repo: settings.repo, path, text, baseText: state.text, sha: state.sha };
    const stored = writeDraft(draft);
    setStorageError(!stored);
    setState({ ...state, draft });
  }

  async function save() {
    if (state.status !== 'ready' || saving) return;
    const draft = state.draft ?? { repo: settings.repo, path, text: plainText(state.text), baseText: state.text, sha: state.sha };
    setSaving(true);
    setMessage('Saving…');
    let result;
    try {
      result = await saveDraft(draft, settings.token);
    } catch {
      setMessage('Could not prepare this save. Your draft is safe.');
      setSaving(false);
      return;
    }
    if (result.type === 'saved') {
      onSaved(path, result.sha);
      const latest = readDraft(settings.repo, path);
      if (latest && latest.text !== result.sentText) {
        const rebased = { ...latest, baseText: result.text, sha: result.sha, lastSentHash: undefined };
        setStorageError(!writeDraft(rebased));
        setState(current => current.path === path && current.status === 'ready'
          ? { ...current, text: result.text, sha: result.sha, draft: rebased, message: 'Saved. Newer edits are still a draft.' }
          : current);
      } else {
        const removed = removeDraft(settings.repo, path);
        setStorageError(!removed);
        setState(current => current.path === path && current.status === 'ready'
          ? { ...current, text: result.text, sha: result.sha, draft: removed ? null : latest, message: removed ? 'Saved.' : 'Saved, but browser storage could not remove the old draft.' }
          : current);
        if (removed) setEditing(false);
      }
      setMessage('');
    } else if (result.type === 'unchanged') {
      const removed = removeDraft(settings.repo, path);
      setStorageError(!removed);
      setState(current => current.path === path && current.status === 'ready'
        ? { ...current, draft: removed ? null : current.draft, message: removed ? '' : 'No changes; browser storage could not remove the old draft.' }
        : current);
      if (removed) setEditing(false);
      setMessage(removed ? 'No changes to save.' : 'No changes to save.');
    } else if (result.type === 'conflict') setMessage('This note changed on GitHub since your draft began. Your draft is safe; combining changes is not available here yet.');
    else if (result.type === 'deleted') setMessage('This note was deleted on GitHub. Your draft is safe on this device.');
    else if (result.type === 'permission') setMessage('GitHub refused this save. Check that your token has Contents write access. Your draft is safe.');
    else if (result.type === 'rejected') setMessage('GitHub rejected this save. Your draft is safe; check the file and try again.');
    else setMessage('Could not save. Check your connection and try again. Your draft is safe.');
    setSaving(false);
  }

  function discard() {
    if (!window.confirm('Discard this draft? This cannot be undone.')) return;
    const removed = removeDraft(settings.repo, path);
    setStorageError(!removed);
    if (state.status === 'ready') setState({ ...state, draft: null, message: removed ? '' : 'Could not remove the draft from browser storage.' });
    if (removed) setEditing(false);
    setMessage(removed ? 'Draft discarded.' : 'Could not remove the draft from browser storage.');
  }

  if (state.path !== path || state.status === 'loading') return <main class="panel loading-panel"><p>Opening note…</p></main>;
  if (state.status === 'missing') return <main class="panel note-panel"><p role="alert" class="error">This note does not exist and has no saved draft.</p><button onClick={onBack}>Back to folder</button></main>;
  if (state.status === 'unsupported') return <main class="panel note-panel"><p role="alert" class="error">This file can't be shown as text.</p><button onClick={onBack}>Back to folder</button></main>;
  if (state.status === 'error') return <main class="panel note-panel"><p role="alert" class="error">{state.message}</p><button onClick={onBack}>Back to folder</button></main>;
  const text = state.draft?.text ?? plainText(state.text);
  return <main class="panel note-panel">
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back to folder">‹</button>
      <h1>{title}</h1>
    </header>
    {(state.message || state.draft && !editing) && <p role="status" class="draft-indicator">{state.message || 'This note has an unsaved draft.'}</p>}
    {editing ? <>
      <label class="editor-label" for="note-text">Note text</label>
      <div class="edit-actions">
        <button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        {state.draft && <button class="secondary-button" onClick={discard} disabled={saving}>Discard draft</button>}
      </div>
      <textarea id="note-text" aria-label="Note text" value={text} onInput={(event) => persist((event.currentTarget as HTMLTextAreaElement).value)} />
      {storageError && <p role="alert" class="error">Could not keep this draft on your phone. Free storage space or check browser storage settings.</p>}
      {message && <p role="status">{message}</p>}
    </> : <>
      <div class="note-actions"><button onClick={() => { setEditing(true); setMessage(''); }} disabled={saving}>Edit</button>{state.draft && <button class="secondary-button" onClick={discard}>Discard draft</button>}</div>
      {message && <p role="status">{message}</p>}
      <article class="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(plainText(state.draft ? state.draft.text : state.text)) }} />
    </>}
  </main>;
}
