import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getBlob, getFile, GitHubError, putFile } from '../github/api';
import { isTextFile, type NoteFile } from '../files/file-list';
import { readDraft, removeDraft, writeDraft, type NoteDraft } from '../edit/drafts';
import { saveDraft, waitForRunningSave, type SaveResult } from '../edit/save';
import { combineLines } from '../edit/merge';
import { ConflictScreen } from '../edit/conflict-screen';
import { diagramEnricher } from '../markdown/diagram-enricher';
import { headingId } from '../markdown/heading-id';
import { mathEnricher } from '../markdown/math-enricher';
import { renderPlainText } from '../markdown/plain-text';
import { renderMarkdownAsync } from '../markdown/render';
import { finishScrollRestore, restoreScrollPosition } from '../routes/scroll';
import { NotTextError } from '../files/text-content';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  path: string;
  heading?: string;
  onBack(): void;
  onSaved(path: string, sha: string): void;
}

type State =
  | { path: string; status: 'loading' }
  | { path: string; status: 'ready'; text: string; sha: string; draft: NoteDraft | null; message: string }
  | { path: string; status: 'missing' }
  | { path: string; status: 'unsupported' }
  | { path: string; status: 'error'; message: string };

interface RenderedContent {
  path: string;
  source: string;
  content: string;
}

export function NoteScreen({ settings, files, path, heading, onBack, onSaved }: Props) {
  const [state, setState] = useState<State>({ path, status: 'loading' });
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [rendered, setRendered] = useState<RenderedContent | null>(null);
  const article = useRef<HTMLElement>(null);
  const latestFiles = useRef(files);
  const renderVersion = useRef(0);
  latestFiles.current = files;
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const source = state.status === 'ready' ? (state.draft?.text ?? state.text) : '';
  const displayText = source.startsWith('\uFEFF') ? source.slice(1) : source;

  useLayoutEffect(() => {
    if (!editing) return;
    const viewport = window.visualViewport;
    const updateHeight = () => document.documentElement.style.setProperty('--visible-height', `${viewport?.height ?? window.innerHeight}px`);
    updateHeight();
    viewport?.addEventListener('resize', updateHeight);
    window.addEventListener('resize', updateHeight);
    return () => {
      viewport?.removeEventListener('resize', updateHeight);
      window.removeEventListener('resize', updateHeight);
      document.documentElement.style.removeProperty('--visible-height');
    };
  }, [editing]);

  useEffect(() => {
    let active = true;
    setState({ path, status: 'loading' });
    const [owner, repo] = settings.repo.split('/');
    async function openNote() {
      await waitForRunningSave(settings.repo, path);
      if (!active) return;
      const draft = readDraft(settings.repo, path);
      const file = latestFiles.current.find(item => item.type === 'blob' && item.path === path && isTextFile(item.path));
      if (!file) {
        if (draft) setState({ path, status: 'ready', text: draft.baseText, sha: draft.sha, draft, message: 'This note is unavailable from GitHub. Your draft is safe on this device.' });
        else setState({ path, status: 'missing' });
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

  useEffect(() => {
    if (state.status !== 'ready' || editing) return;
    const version = ++renderVersion.current;
    let active = true;
    const markdown = path.toLowerCase().endsWith('.md') || path.toLowerCase().endsWith('.markdown');
    const content = markdown
      ? renderMarkdownAsync(displayText, files, path, [mathEnricher, diagramEnricher])
      : Promise.resolve(renderPlainText(displayText));
    void content.then(html => {
      if (active && version === renderVersion.current) setRendered({ path, source: displayText, content: html });
    });
    return () => {
      active = false;
      if (version === renderVersion.current) renderVersion.current += 1;
    };
  }, [editing, path, files, state.status, displayText]);

  useEffect(() => {
    if (state.status !== 'ready' || editing || rendered?.path !== path || rendered.source !== displayText) return;
    if (!restoreScrollPosition() && heading) {
      const id = heading.startsWith('^') ? heading.slice(1) : headingId(heading);
      article.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start' });
    }
    finishScrollRestore();
  }, [state.status, editing, path, heading, rendered, displayText]);

  function persist(text: string) {
    if (state.status !== 'ready') return;
    const latest = readDraft(settings.repo, path);
    const draft: NoteDraft = latest
      ? { ...latest, text }
      : { repo: settings.repo, path, text, baseText: state.text, baseSha: state.sha, sha: state.sha };
    const stored = writeDraft(draft);
    setStorageError(!stored);
    setState({ ...state, draft });
  }

  async function save() {
    if (state.status !== 'ready' || saving) return;
    let draft = readDraft(settings.repo, path) ?? state.draft ?? { repo: settings.repo, path, text: displayText, baseText: state.text, baseSha: state.sha, sha: state.sha };
    if (draft.conflict) draft = { ...draft, baseText: draft.conflict.currentText, baseSha: draft.conflict.currentSha, sha: draft.conflict.currentSha, conflict: undefined };
    setSaving(true);
    setMessage('Saving…');
    let result: SaveResult = { type: 'failed' };
    let autoCombined = false;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        result = await saveDraft(draft, settings.token, onSaved);
        if (result.type !== 'conflict') break;
        const [owner, repo] = settings.repo.split('/');
        const current = await getFile(owner, repo, path, settings.token);
        const latest = readDraft(settings.repo, path) ?? draft;
        if (latest.baseSha === null || latest.baseSha !== latest.sha) {
          const unknown = { ...latest, conflict: { currentText: current.text, currentSha: current.sha, draftText: latest.text, choices: [null] } };
          writeDraft(unknown);
          draft = unknown;
          break;
        }
        const combined = combineLines(latest.baseText, latest.text, current.text);
        if (combined.conflicts.length) {
          const unresolved = { ...latest, conflict: { currentText: current.text, currentSha: current.sha, draftText: latest.text, choices: combined.conflicts.map(() => null) } };
          writeDraft(unresolved);
          draft = unresolved;
          break;
        }
        autoCombined = true;
        draft = { ...latest, text: combined.text, baseText: current.text, baseSha: current.sha, sha: current.sha, conflict: undefined, lastSentHash: undefined };
        writeDraft(draft);
        if (attempt === 3) break;
      }
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) {
        setDeleted(true);
        setMessage('This note was deleted on GitHub. Your draft is safe on this device.');
        setSaving(false);
        return;
      }
      setMessage('Could not prepare this save. Your draft is safe.');
      setSaving(false);
      return;
    }
    if (result.type === 'conflict' && draft.conflict) {
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft, message: 'Resolve the overlapping changes. Your draft is safe.' } : current);
      setEditing(false);
      setMessage('Resolve the overlapping changes. Your draft is safe.');
    } else if (result.type === 'saved') {
      setDeleted(false);
      const latest = readDraft(settings.repo, path);
      const newerDraft = latest && latest.text !== result.sentText;
      setState(current => current.path === path && current.status === 'ready'
        ? { ...current, text: result.text, sha: result.sha, draft: latest, message: newerDraft ? 'Saved. Newer edits are still a draft.' : autoCombined ? 'Changes combined and saved.' : 'Saved.' }
        : current);
      setMessage(newerDraft ? 'Saved. Newer edits are still a draft.' : autoCombined ? 'Changes combined and saved.' : '');
      if (!newerDraft) setEditing(false);
    } else if (result.type === 'unchanged') {
      const latest = readDraft(settings.repo, path);
      setState(current => current.path === path && current.status === 'ready'
        ? { ...current, draft: latest, message: 'No changes to save.' }
        : current);
      setEditing(false);
      setMessage('No changes to save.');
    } else if (result.type === 'conflict') setMessage('GitHub changed this note again. Your draft is safe; try saving again to check the newest version.');
    else if (result.type === 'deleted') {
      const deletedMessage = 'This note was deleted on GitHub. Your draft is safe on this device.';
      setDeleted(true);
      setEditing(false);
      setState(current => current.path === path && current.status === 'ready' ? { ...current, message: deletedMessage, draft: readDraft(settings.repo, path) } : current);
      setMessage(deletedMessage);
    }
    else if (result.type === 'permission') setMessage('GitHub refused this save. Check that your token has Contents write access. Your draft is safe.');
    else if (result.type === 'rejected') setMessage('GitHub rejected this save. Your draft is safe; check the file and try again.');
    else setMessage('Could not save. Check your connection and try again. Your draft is safe.');
    setSaving(false);
  }

  async function saveDeletedAsNew() {
    if (state.status !== 'ready' || saving) return;
    const draft = readDraft(settings.repo, path) ?? state.draft;
    if (!draft) return;
    setSaving(true);
    setMessage('Saving as a new note…');
    const [owner, repo] = settings.repo.split('/');
    try {
      const response = await putFile(owner, repo, path, settings.token, null, draft.text);
      const latest = readDraft(settings.repo, path);
      if (latest?.text === draft.text) removeDraft(settings.repo, path);
      onSaved(path, response.content.sha);
      setState(current => current.path === path && current.status === 'ready' ? { ...current, text: draft.text, sha: response.content.sha, draft: readDraft(settings.repo, path), message: 'Draft saved as a new note.' } : current);
      setDeleted(false);
      setMessage('Draft saved as a new note.');
      setEditing(false);
    } catch {
      setMessage('Could not create this note. Your draft is safe.');
    }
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
  if (state.status === 'missing') return <main class="panel note-panel"><p role="alert" class="error">This note does not exist and has no saved draft.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'unsupported') return <main class="panel note-panel"><p role="alert" class="error">This file can't be shown as text.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'error') return <main class="panel note-panel"><p role="alert" class="error">{state.message}</p><button onClick={onBack}>Back</button></main>;

  return <main class="panel note-panel">
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back">‹</button>
      <h1>{title}</h1>
    </header>
    {!editing && (state.message || state.draft) && <p role="status" class="draft-indicator">{state.message || 'This note has an unsaved draft.'}</p>}
    {state.draft?.conflict ? <ConflictScreen
      draft={state.draft}
      onDraft={draft => { writeDraft(draft); setState(current => current.path === path && current.status === 'ready' ? { ...current, draft } : current); }}
      onSave={() => void save()}
      onDiscard={discard}
      saving={saving}
    /> : editing ? <>
      <label class="editor-label" for="note-text">Note text</label>
      <div class="edit-actions">
        <button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button class="secondary-button" onClick={() => { setEditing(false); setMessage(''); }} disabled={saving}>Preview</button>
        {state.draft && <button class="secondary-button" onClick={discard} disabled={saving}>Discard draft</button>}
      </div>
      <textarea id="note-text" aria-label="Note text" value={state.draft?.text ?? displayText} onInput={(event) => persist((event.currentTarget as HTMLTextAreaElement).value)} />
      {storageError && <p role="alert" class="error">Could not keep this draft on your phone. Free storage space or check browser storage settings.</p>}
      {message && <p role="status">{message}</p>}
    </> : <>
      <div class="note-actions">
        <button onClick={() => { setEditing(true); setMessage(''); }} disabled={saving}>Edit</button>
        {state.draft && <button class="secondary-button" onClick={discard}>Discard draft</button>}
      </div>
      {deleted && <div class="deleted-actions">
        <button onClick={() => void saveDeletedAsNew()} disabled={saving}>Save draft as new note</button>
        <button class="secondary-button" onClick={discard} disabled={saving}>Discard draft</button>
      </div>}
      {rendered?.path === path && rendered.source === displayText
        ? <article ref={article} class="markdown-body" dangerouslySetInnerHTML={{ __html: rendered.content }} />
        : <p role="status">Rendering note…</p>}
    </>}
  </main>;
}
