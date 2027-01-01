import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getBlob, GitHubError } from '../github/api';
import { observeAttachments } from '../attachments/lazy-attachments';
import { isTextFile, type NoteFile } from '../files/file-list';
import { draftStorageKey, readDraft, removeDraft, restoreLineEndings, writeDraft, type NoteDraft } from '../edit/drafts';
import { waitForRunningSave } from '../edit/save';
import { ConflictScreen } from '../edit/conflict-screen';
import { saveResolvingConflicts } from '../edit/resolve-save';
import { combineLines } from '../edit/merge';
import { saveNewDraft } from '../edit/create-note';
import { diagramEnricher } from '../markdown/diagram-enricher';
import { headingId } from '../markdown/heading-id';
import { mathEnricher } from '../markdown/math-enricher';
import { renderPlainText } from '../markdown/plain-text';
import { renderMarkdownAsync } from '../markdown/render';
import { finishScrollRestore, restoreScrollPosition } from '../routes/scroll';
import { toggleTaskMarker } from '../markdown/toggle-task-marker';
import { NotTextError } from '../files/text-content';
import { failureMessage } from '../session/failures';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  path: string;
  refreshVersion: number;
  heading?: string;
  onBack(): void;
  onCreate(path: string): void;
  onOpen(path: string): void;
  onSaved(path: string, sha: string, commit?: { sha: string; parentSha: string }): void;
  retrySignal: number;
  refreshing: boolean;
  changed: boolean;
  refreshError: string;
  pullPrompt: string;
  refresh(): void;
}

type State =
  | { path: string; status: 'loading' }
  | { path: string; status: 'ready'; text: string; sha: string; draft: NoteDraft | null; message: string; relocatedPath?: string }
  | { path: string; status: 'missing' }
  | { path: string; status: 'unsupported' }
  | { path: string; status: 'error'; message: string };

interface RenderedContent {
  path: string;
  source: string;
  content: string;
  files: NoteFile[];
  version: number;
}

export function NoteScreen({ settings, files, path, refreshVersion, heading, onBack, onCreate, onOpen, onSaved, retrySignal, refreshing, changed, refreshError, pullPrompt, refresh }: Props) {
  const [state, setState] = useState<State>({ path, status: 'loading' });
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [rendered, setRendered] = useState<RenderedContent | null>(null);
  const article = useRef<HTMLElement>(null);
  const attachmentCache = useRef(new Map<string, Promise<Blob>>());
  const attachmentUrls = useRef(new Map<string, string>());
  const noteCache = useRef(new Map<string, Promise<string>>());
  const latestFiles = useRef(files);
  useEffect(() => {
    const draftKey = draftStorageKey(settings.repo, path);
    const updateFromStorage = (event: StorageEvent) => {
      if (event.key !== draftKey && event.key !== `${draftKey}:base`) return;
      const latest = readDraft(settings.repo, path);
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: latest } : current);
    };
    window.addEventListener('storage', updateFromStorage);
    return () => window.removeEventListener('storage', updateFromStorage);
  }, [settings.repo, path]);
  useEffect(() => () => {
    for (const url of attachmentUrls.current.values()) URL.revokeObjectURL(url);
    attachmentUrls.current.clear();
  }, []);
  const renderVersion = useRef(0);
  const scrollRestoreKey = useRef('');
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
    if (state.path === path && state.status === 'ready') return;
    let active = true;
    setDeleted(false);
    setState({ path, status: 'loading' });
    const [owner, repo] = settings.repo.split('/');
    async function openNote() {
      await waitForRunningSave(settings.repo, path);
      if (!active) return;
      const draft = readDraft(settings.repo, path);
      const file = latestFiles.current.find(item => item.type === 'blob' && item.path === path && isTextFile(item.path));
      if (!file) {
        if (draft) {
          setDeleted(true);
          setState({ path, status: 'ready', text: draft.baseText, sha: draft.sha, draft, message: 'This note is unavailable from GitHub. Your draft is safe on this device.' });
        }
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
          setDeleted(missing);
          setState({ path, status: 'ready', text: draft.baseText, sha: draft.sha, draft, message: missing
            ? 'This note is no longer available on GitHub. Your draft is safe on this device.'
            : `${failureMessage(error, 'read')} Your draft is safe on this device.` });
        } else if (error instanceof NotTextError) setState({ path, status: 'unsupported' });
        else if (error instanceof GitHubError && error.kind === 'not-found') setState({ path, status: 'missing' });
        else setState({ path, status: 'error', message: failureMessage(error, 'read') });
      }
    }
    void openNote();
    return () => { active = false; };
  }, [settings.repo, path, retrySignal]);

  useEffect(() => {
    if (refreshVersion === 0 || state.status !== 'ready') return;
    let active = true;
    const [owner, repo] = settings.repo.split('/');
    const draft = readDraft(settings.repo, path);
    if (draft?.conflict) return;
    const file = files.find(item => item.type === 'blob' && item.path === path && isTextFile(item.path));
    if (!file) {
      const moved = files.find(item => item.type === 'blob' && item.sha === (draft?.sha ?? state.sha));
      setState(current => current.status === 'ready' && current.path === path
        ? { ...current, relocatedPath: moved?.path, message: draft ? 'This note was deleted or moved on GitHub. Your draft is safe on this device.' : 'This note was deleted or moved on GitHub.' }
        : current);
      return;
    }
    if (file.sha === (draft?.sha ?? state.sha)) return;
    void getBlob(owner, repo, file.sha, settings.token).then(text => {
      if (!active) return;
      const latestDraft = readDraft(settings.repo, path);
      setState(current => current.status === 'ready' && current.path === path
        ? latestDraft
          ? { ...current, draft: latestDraft, message: file.sha === latestDraft.sha
            ? current.message
            : 'This note changed on GitHub. Your draft is safe on this device.' }
          : { ...current, text, sha: file.sha, message: '' }
        : current);
    }).catch(error => {
      if (!active) return;
      const missing = error instanceof GitHubError && error.status === 404;
      const latestDraft = readDraft(settings.repo, path);
      const message = missing
        ? latestDraft ? 'This note is no longer available on GitHub. Your draft is safe on this device.' : 'This note is no longer available on GitHub.'
        : `${failureMessage(error, 'read')}${latestDraft ? ' Your draft is safe on this device.' : ''}`;
      setState(current => current.status === 'ready' && current.path === path
        ? { ...current, draft: latestDraft, message }
        : current);
    });
    return () => { active = false; };
  }, [refreshVersion]);

  useEffect(() => {
    if (state.path !== path || state.status !== 'ready' || editing || rendered?.path !== path || rendered.source !== displayText || !article.current) return;
    return observeAttachments(article.current, {
      owner: settings.repo.split('/')[0],
      repo: settings.repo.split('/')[1],
      token: settings.token,
      files,
      currentPath: path,
      cache: attachmentCache.current,
      urls: attachmentUrls.current,
      noteCache: noteCache.current,
    });
  }, [state, editing, path, settings.repo, settings.token, files, rendered, displayText]);

  useEffect(() => {
    if (state.status !== 'ready' || editing || (rendered?.path === path && rendered.source === displayText && rendered.files === files)) return;
    const version = ++renderVersion.current;
    let active = true;
    const markdown = path.toLowerCase().endsWith('.md') || path.toLowerCase().endsWith('.markdown');
    const content = markdown
      ? renderMarkdownAsync(displayText, files, path, [mathEnricher, diagramEnricher])
      : Promise.resolve(renderPlainText(displayText));
    void content.then(html => {
      if (active && version === renderVersion.current) setRendered({ path, source: displayText, content: html, files, version });
    });
    return () => {
      active = false;
      if (version === renderVersion.current) renderVersion.current += 1;
    };
  }, [editing, path, files, state.status, displayText, rendered]);

  useEffect(() => {
    if (editing || rendered?.path !== path) return;
    for (const checkbox of article.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-source-line]') ?? []) {
      if (checkbox.dataset.embedded === 'true' || checkbox.closest('.embedded-note-body')) continue;
      if (!checkbox.parentElement?.classList.contains('task-checkbox-target')) {
        const target = document.createElement('span');
        target.className = 'task-checkbox-target';
        checkbox.before(target);
        target.append(checkbox);
      }
      checkbox.disabled = false;
    }
  }, [editing, path, rendered]);

  function onArticleClick(event: MouseEvent) {
    const target = event.target;
    const checkbox = target instanceof HTMLInputElement
      ? target
      : target instanceof HTMLElement
        ? target.closest('.task-checkbox-target')?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null
        : null;
    if (!checkbox || checkbox.disabled || checkbox.dataset.embedded === 'true' || checkbox.closest('.embedded-note-body')) return;
    if (target !== checkbox) checkbox.checked = !checkbox.checked;
    const sourceLine = Number(checkbox.dataset.sourceLine);
    const text = readDraft(settings.repo, path)?.text ?? displayText;
    const updated = Number.isInteger(sourceLine) && sourceLine > 0
      ? toggleTaskMarker(text, sourceLine, checkbox.checked)
      : null;
    if (updated === null) {
      checkbox.checked = !checkbox.checked;
      setMessage('This checkbox no longer matches the note text. Refresh and try again.');
      return;
    }
    if (updated !== text) {
      persist(updated);
      setRendered(current => current?.path === path ? { ...current, source: updated } : current);
      setMessage('');
    }
  }

  useEffect(() => {
    if (state.status !== 'ready' || editing || rendered?.path !== path || rendered.source !== displayText) return;
    const key = JSON.stringify([path, rendered.version, heading ?? '']);
    if (scrollRestoreKey.current === key) return;
    scrollRestoreKey.current = key;
    if (!restoreScrollPosition() && heading) {
      const id = heading.startsWith('^') ? heading.slice(1) : headingId(heading);
      article.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start' });
    }
    finishScrollRestore();
  }, [state.status, editing, path, heading, rendered, displayText]);

  function persist(text: string) {
    if (state.status !== 'ready') return;
    const latest = readDraft(settings.repo, path);
    const baseText = latest?.baseText.startsWith('\uFEFF') ? latest.baseText.slice(1) : latest?.baseText;
    if (!saving && latest && latest.lastSentHash === undefined && latest.baseSha !== null && latest.baseSha === latest.sha && text === baseText) {
      const removed = removeDraft(settings.repo, path);
      setStorageError(!removed);
      setState({ ...state, draft: removed ? null : latest });
      return;
    }
    const draft: NoteDraft = latest
      ? { ...latest, text }
      : { repo: settings.repo, path, text, baseText: state.text, baseSha: state.sha, sha: state.sha };
    const stored = writeDraft(draft);
    setStorageError(!stored);
    setState({ ...state, draft });
  }

  async function save() {
    if (state.status !== 'ready' || saving) return;
    const draft = readDraft(settings.repo, path) ?? state.draft ?? { repo: settings.repo, path, text: displayText, baseText: state.text, baseSha: state.sha, sha: state.sha };
    setSaving(true);
    setMessage('Saving…');
    let outcome;
    try {
      outcome = await saveResolvingConflicts(draft, settings.token, onSaved);
    } catch (error) {
      const latest = readDraft(settings.repo, path);
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: latest } : current);
      if (error instanceof GitHubError && error.status === 404) {
        setDeleted(true);
        setMessage('This note was deleted on GitHub. Your draft is safe on this device.');
        setSaving(false);
        return;
      }
      setMessage(failureMessage(error, 'save'));
      setSaving(false);
      return;
    }
    const { result, draft: resolvedDraft, combined: autoCombined } = outcome;
    if (result.type === 'saved') {
      const latest = readDraft(settings.repo, path);
      if (latest && latest.text !== result.sentText) {
        const typed = combineLines(result.sentText, latest.text, result.text);
        if (typed.conflicts.length) {
          const conflictDraft: NoteDraft = {
            ...latest,
            baseText: result.sentText,
            baseSha: result.sha,
            sha: result.sha,
            conflict: {
              currentText: result.text,
              currentSha: result.sha,
              draftText: latest.text,
              choices: typed.conflicts.map(() => null),
            },
          };
          writeDraft(conflictDraft);
        } else {
          writeDraft({ ...latest, text: typed.text, baseText: result.text, baseSha: result.sha, sha: result.sha, conflict: undefined, lastSentHash: undefined });
        }
      }
    }
    const storedDraft = readDraft(settings.repo, path);
    setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: storedDraft } : current);
    if (result.type === 'conflict' && resolvedDraft.conflict) {
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: storedDraft ?? resolvedDraft, message: 'Resolve the overlapping changes. Your draft is safe.' } : current);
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
    else if (result.type === 'permission') {
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: storedDraft } : current);
      setMessage('This token cannot save changes. Check that it has Contents write access. Your draft is safe.');
    }
    else if (result.type === 'rejected') {
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: storedDraft } : current);
      setMessage('GitHub rejected this save. Your draft is safe; check the file and try again.');
    }
    else {
      setState(current => current.path === path && current.status === 'ready' ? { ...current, draft: storedDraft } : current);
      setMessage(failureMessage(result.type === 'failed' ? result.error : null, 'save'));
    }
    setSaving(false);
  }

  async function saveDeletedAsNew() {
    if (state.status !== 'ready' || saving) return;
    const draft = readDraft(settings.repo, path) ?? state.draft;
    if (!draft) return;
    setSaving(true);
    setMessage('Saving as a new note…');
    const newDraft = { ...draft, baseSha: null, sha: '', conflict: undefined };
    try {
      const result = await saveNewDraft(newDraft, settings.token, onSaved, { fromDeleted: true });
      if (result.type === 'saved') {
        const latest = readDraft(settings.repo, path);
        const savedText = restoreLineEndings(draft.baseText, draft.text);
        setState(current => current.path === path && current.status === 'ready'
          ? { ...current, text: savedText, sha: latest?.sha ?? current.sha, draft: latest, message: 'Draft saved as a new note.' }
          : current);
        setDeleted(false);
        setMessage('Draft saved as a new note.');
        setEditing(false);
      } else setMessage(result.type === 'failed' ? failureMessage(result.error, 'save') : 'That path is already taken. Your draft is safe.');
    } catch (error) {
      setMessage(failureMessage(error, 'save'));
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
  if (state.status === 'missing') return <main class="panel note-panel"><p role="alert" class="error">This note does not exist and has no saved draft.</p>{/\.md$/i.test(path) || !path.includes('.') ? <button onClick={() => onCreate(path)}>Create note</button> : null}<button class="secondary-button" onClick={onBack}>Back</button></main>;
  if (state.status === 'unsupported') return <main class="panel note-panel"><p role="alert" class="error">This file can't be shown as text.</p><button onClick={onBack}>Back</button></main>;
  if (state.status === 'error') return <main class="panel note-panel"><p role="alert" class="error">{state.message}</p><button onClick={onBack}>Back</button></main>;

  return <main class={`panel note-panel${!editing && state.draft ? ' has-tick-save-bar' : ''}`}>
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back">‹</button>
      <h1>{title}</h1>
      <div class="refresh-controls">
        {changed && <button type="button" class="change-notice" onClick={refresh}>Changes available</button>}
        <button type="button" class="refresh-button" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </div>
    </header>
    {pullPrompt && <p role="status" class="pull-prompt">{pullPrompt}</p>}
    {refreshError && <p role="status" class="refresh-error">{refreshError}</p>}
    {!editing && (message || state.message || state.draft) && <p role="status" class="draft-indicator">{message || state.message || 'This note has an unsaved draft.'}</p>}
    {!editing && state.status === 'ready' && state.relocatedPath && <button class="secondary-button" onClick={() => onOpen(state.relocatedPath!)}>Open moved note</button>}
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
      {state.message && <p role="status" class="draft-indicator">{state.message}</p>}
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
        ? <article key={rendered.version} ref={article} class="markdown-body" onClick={onArticleClick} dangerouslySetInnerHTML={{ __html: rendered.content }} />
        : <p role="status">Rendering note…</p>}
      {state.draft && <div class="tick-save-bar"><button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div>}
    </>}
  </main>;
}
