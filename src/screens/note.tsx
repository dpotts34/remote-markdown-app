import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getTextBySha, getFile, GitHubError } from '../github/api';
import { observeAttachments } from '../attachments/lazy-attachments';
import { isNote } from '../files/file-kind';
import { titleOf } from '../files/paths';
import { isTextFile, type RepoEntry } from '../files/file-list';
import { isDraftStored, onDraftChange, readDraft, removeDraft, restoreLineEndings, writeDraft } from '../edit/drafts';
import { waitForRunningSave, type SaveResult, type UpdateFileSha } from '../edit/save';
import { ConflictScreen } from '../edit/conflict-screen';
import { saveResolvingConflicts } from '../edit/resolve-save';
import { saveNewDraft } from '../edit/create-note';
import { diagramEnricher } from '../markdown/diagram-enricher';
import { headingId } from '../markdown/heading-id';
import { mathEnricher } from '../markdown/math-enricher';
import { renderPlainText } from '../markdown/plain-text';
import { renderMarkdown } from '../markdown/render';
import { finishScrollRestore, restoreScrollPosition } from '../routes/scroll';
import { toggleTaskMarker } from '../markdown/toggle-task-marker';
import { NotTextError } from '../files/text-content';
import { failureMessage } from '../session/failures';
import type { SavedSettings } from '../session/settings';
import { DiscardDraftDialog } from './confirm-dialog';
import { FileLocation } from './folder-path';
import { HomeButton } from './home-button';
import { RefreshControls, RefreshMessages } from './refresh-controls';

interface Props {
  settings: SavedSettings;
  files: RepoEntry[];
  path: string;
  refreshVersion: number;
  heading?: string;
  onBack(): void;
  onCreate(path: string): void;
  onOpen(path: string): void;
  onSaved: UpdateFileSha;
  retrySignal: number;
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; text: string; sha: string }
  | { status: 'missing' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

interface RenderedContent {
  source: string;
  content: string;
  files: RepoEntry[];
  version: number;
}

/** Where the cursor belongs after text elsewhere in the note was replaced: next to the same words as before. */
function movedCursor(before: string, after: string, position: number): number {
  for (const reach of [200, 50, 10]) {
    const start = Math.max(0, position - reach);
    const found = after.indexOf(before.slice(start, position + reach));
    if (found >= 0) return found + position - start;
  }
  return Math.min(position, after.length);
}

/** Shows one file. Use a separate instance per path: everything here belongs to that file. */
export function NoteScreen({ settings, files, path, refreshVersion, heading, onBack, onCreate, onOpen, onSaved, retrySignal }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });
  // Always the stored draft. Saving can rewrite it, so the screen never keeps its own version.
  const [draft, setDraft] = useState(() => readDraft(settings.repo, path));
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [relocatedPath, setRelocatedPath] = useState<string>();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [message, setMessage] = useState('');
  const [rendered, setRendered] = useState<RenderedContent | null>(null);
  const article = useRef<HTMLElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const cursor = useRef<{ text: string; position: number } | null>(null);
  const attachmentCache = useRef(new Map<string, Promise<Blob>>());
  const attachmentUrls = useRef(new Map<string, string>());
  const noteCache = useRef(new Map<string, Promise<string>>());
  const latestFiles = useRef(files);
  useLayoutEffect(() => onDraftChange(settings.repo, path, () => {
    if (editor.current) cursor.current = { text: editor.current.value, position: editor.current.selectionStart };
    setDraft(readDraft(settings.repo, path));
  }), [settings.repo, path]);
  useLayoutEffect(() => {
    const before = cursor.current;
    cursor.current = null;
    if (!before || !editor.current || editor.current.value === before.text) return;
    const position = movedCursor(before.text, editor.current.value, before.position);
    editor.current.setSelectionRange(position, position);
  }, [draft]);
  useEffect(() => () => {
    for (const url of attachmentUrls.current.values()) URL.revokeObjectURL(url);
    attachmentUrls.current.clear();
  }, []);
  const renderVersion = useRef(0);
  const scrollRestoreKey = useRef('');
  latestFiles.current = files;
  const kind = isNote(path) ? 'note' : 'file';
  const textLabel = isNote(path) ? 'Note text' : 'File text';
  const title = titleOf(path);
  const source = state.status === 'ready' ? (draft?.text ?? state.text) : '';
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

  async function fetchNote(): Promise<{ text: string; sha: string }> {
    const file = latestFiles.current.find(item => item.type === 'blob' && item.path === path);
    if (file) return { text: await getTextBySha(settings.repo, file.sha, settings.token), sha: file.sha };
    // The list can be cut short or out of date, so only GitHub can say a file doesn't exist.
    const note = await getFile(settings.repo, path, settings.token);
    onSaved(path, note.sha);
    return note;
  }

  useEffect(() => {
    if (state.status === 'ready') return;
    let active = true;
    async function openNote() {
      setState({ status: 'loading' });
      await waitForRunningSave(settings.repo, path);
      if (!active) return;
      setDraft(readDraft(settings.repo, path));
      if (!isTextFile(path)) {
        setState({ status: 'unsupported' });
        return;
      }
      try {
        const note = await fetchNote();
        if (!active) return;
        setDeleted(false);
        setState({ status: 'ready', ...note });
      } catch (error) {
        if (!active) return;
        const missing = error instanceof GitHubError && error.kind === 'not-found';
        const latest = readDraft(settings.repo, path);
        if (latest) {
          setDeleted(missing);
          setState({ status: 'ready', text: latest.baseText, sha: latest.sha });
          setMessage(missing
            ? `This ${kind} was deleted or moved on GitHub. Your draft is safe on this device.`
            : `${failureMessage(error, 'read')} Your draft is safe on this device.`);
        } else if (error instanceof NotTextError) setState({ status: 'unsupported' });
        else if (missing) setState({ status: 'missing' });
        else setState({ status: 'error', message: failureMessage(error, 'read') });
      }
    }
    void openNote();
    return () => { active = false; };
  }, [retrySignal, refreshVersion]);

  useEffect(() => {
    if (refreshVersion === 0 || state.status !== 'ready') return;
    const shownSha = state.sha;
    const before = readDraft(settings.repo, path);
    if (before?.conflict) return;
    const file = files.find(item => item.type === 'blob' && item.path === path);
    if (file?.sha === (before?.sha ?? shownSha)) {
      setDeleted(false);
      setRelocatedPath(undefined);
      return;
    }
    let active = true;
    void fetchNote().then(note => {
      if (!active) return;
      setDeleted(false);
      setRelocatedPath(undefined);
      const latest = readDraft(settings.repo, path);
      if (!latest) {
        // A save that finished meanwhile already put a newer version on screen.
        setState(current => current.status === 'ready' && current.sha === shownSha ? { status: 'ready', ...note } : current);
        setMessage('');
      } else if (latest.sha !== note.sha) setMessage(`This ${kind} changed on GitHub. Your draft is safe on this device.`);
    }, error => {
      if (!active) return;
      const latest = readDraft(settings.repo, path);
      const draftIsSafe = latest ? ' Your draft is safe on this device.' : '';
      if (error instanceof GitHubError && error.kind === 'not-found') {
        setDeleted(latest !== null);
        setRelocatedPath(files.find(item => item.type === 'blob' && item.sha === (latest?.sha ?? shownSha))?.path);
        setMessage(`This ${kind} was deleted or moved on GitHub.${draftIsSafe}`);
      } else setMessage(failureMessage(error, 'read') + draftIsSafe);
    });
    return () => { active = false; };
  }, [refreshVersion]);

  useEffect(() => {
    if (state.status !== 'ready' || editing || rendered?.source !== displayText || !article.current) return;
    return observeAttachments(article.current, {
      repo: settings.repo,
      token: settings.token,
      files,
      currentPath: path,
      cache: attachmentCache.current,
      urls: attachmentUrls.current,
      noteCache: noteCache.current,
    });
  }, [state, editing, path, settings.repo, settings.token, files, rendered, displayText, retrySignal]);

  useEffect(() => {
    if (state.status !== 'ready' || editing || (rendered?.source === displayText && rendered.files === files)) return;
    const version = ++renderVersion.current;
    let active = true;
    const markdown = isNote(path);
    const content = markdown
      ? renderMarkdown(displayText, files, path, [mathEnricher, diagramEnricher])
      : Promise.resolve(renderPlainText(displayText));
    const ready = content.catch(() => markdown ? renderMarkdown(displayText, files, path) : renderPlainText(displayText));
    void ready.then(html => {
      if (active && version === renderVersion.current) setRendered({ source: displayText, content: html, files, version });
    });
    return () => {
      active = false;
      if (version === renderVersion.current) renderVersion.current += 1;
    };
  }, [editing, path, files, state.status, displayText, rendered]);

  useEffect(() => {
    if (editing || !rendered) return;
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
      setRendered(current => current && { ...current, source: updated });
      setMessage('');
    }
  }

  useEffect(() => {
    if (state.status !== 'ready' || editing || rendered?.source !== displayText) return;
    const key = JSON.stringify([path, rendered.version, heading ?? '']);
    if (scrollRestoreKey.current === key) return;
    scrollRestoreKey.current = key;
    if (!restoreScrollPosition() && heading) {
      const id = heading.startsWith('^') ? `b-${heading.slice(1)}` : `h-${headingId(heading)}`;
      article.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start' });
    }
    finishScrollRestore();
  }, [state.status, editing, path, heading, rendered, displayText]);

  function persist(text: string) {
    if (state.status !== 'ready') return;
    const latest = readDraft(settings.repo, path);
    const undone = latest && !saving && latest.lastSentHash === undefined && latest.baseSha === latest.sha && text === latest.baseText.replace(/^\uFEFF/, '');
    if (undone && removeDraft(settings.repo, path)) setDraft(null);
    else writeDraft(latest ? { ...latest, text } : { repo: settings.repo, path, text, baseText: state.text, baseSha: state.sha, sha: state.sha });
  }

  async function save() {
    if (state.status !== 'ready' || saving) return;
    setSaving(true);
    setMessage('Saving…');
    let result: SaveResult;
    let combined = false;
    try {
      ({ result, combined } = await saveResolvingConflicts(settings.repo, path, settings.token, onSaved));
    } catch (error) {
      result = { type: 'failed', error };
    }
    const latest = readDraft(settings.repo, path);
    setDraft(latest);
    setSaving(false);
    if (result.type === 'saved') {
      setState({ status: 'ready', text: result.text, sha: result.sha });
      setDeleted(false);
      setEditing(editing => editing && latest !== null);
      setMessage(latest ? 'Saved. Newer edits are still a draft.' : combined ? 'Changes combined and saved.' : 'Saved.');
    } else if (result.type === 'unchanged') {
      setEditing(editing => editing && latest !== null);
      await showLatest('No changes to save.');
    } else if (result.type === 'outdated') {
      setEditing(editing => editing && !latest?.conflict);
      setMessage(latest?.conflict
        ? 'Resolve the overlapping changes. Your draft is safe.'
        : `GitHub changed this ${kind} again. Your draft is safe; try saving again to check the newest version.`);
    } else if (result.type === 'deleted') {
      setDeleted(true);
      setEditing(false);
      setMessage(`This ${kind} was deleted on GitHub. Your draft is safe on this device.`);
    } else if (result.type === 'permission') setMessage('This token cannot save changes. Check that it has Contents write access. Your draft is safe.');
    else if (result.type === 'rejected') setMessage('GitHub rejected this save. Your draft is safe; check the file and try again.');
    else setMessage(failureMessage(result.error, 'save'));
  }

  async function saveDeletedAsNew() {
    const original = readDraft(settings.repo, path);
    if (!original || saving) return;
    setSaving(true);
    setMessage('Saving as a new note…');
    try {
      const result = await saveNewDraft({ ...original, baseSha: null, sha: '', conflict: undefined }, settings.token, onSaved, { fromDeleted: true });
      const latest = readDraft(settings.repo, path);
      setDraft(latest);
      if (result.type === 'saved') {
        setState({ status: 'ready', text: restoreLineEndings(original.baseText, original.text), sha: latest?.sha ?? original.sha });
        setDeleted(false);
        setEditing(false);
        setMessage('Draft saved as a new note.');
      } else setMessage(result.type === 'failed' ? failureMessage(result.error, 'save') : 'That path is already taken. Your draft is safe.');
    } catch (error) {
      setMessage(failureMessage(error, 'save'));
    }
    setSaving(false);
  }

  /** The screen may show an older version than GitHub has once its draft is gone. */
  async function showLatest(done: string) {
    setMessage(done);
    try {
      const note = await getFile(settings.repo, path, settings.token);
      setDeleted(false);
      setState({ status: 'ready', ...note });
      onSaved(path, note.sha);
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'not-found' && !readDraft(settings.repo, path)) setState({ status: 'missing' });
      else setMessage(`${done} ${failureMessage(error, 'read')}`);
    }
  }

  async function discard() {
    setConfirmDiscard(false);
    if (!removeDraft(settings.repo, path)) {
      setMessage('Could not remove the draft from browser storage.');
      return;
    }
    setDraft(null);
    setEditing(false);
    await showLatest('Draft discarded.');
  }

  if (state.status === 'loading') return <main class="panel loading-panel"><p>Opening {kind}…</p></main>;
  if (state.status !== 'ready') {
    return <main class="panel note-panel">
      <header class="note-header">
        <div class="note-toolbar">
          <button class="back-button" onClick={onBack} aria-label="Back">‹</button>
          <HomeButton />
          <RefreshControls />
        </div>
        <h1>{title}</h1>
        <FileLocation path={path} />
      </header>
      <RefreshMessages />
      <p role="alert" class="error">{state.status === 'missing'
        ? `This ${kind} does not exist and has no saved draft.`
        : state.status === 'unsupported' ? "This file can't be shown as text." : state.message}</p>
      {state.status === 'missing' && /\.md$/i.test(path) && <button onClick={() => onCreate(path)}>Create note</button>}
    </main>;
  }

  return <main class={`panel note-panel${!editing && draft ? ' has-tick-save-bar' : ''}`}>
    <header class="note-header">
      <div class="note-toolbar">
        <button class="back-button" onClick={onBack} aria-label="Back">‹</button>
        <HomeButton />
        <RefreshControls />
        {!editing && !draft?.conflict && <button onClick={() => { setEditing(true); setMessage(''); }} disabled={saving}>Edit</button>}
      </div>
      <h1>{title}</h1>
      {!editing && <FileLocation path={path} />}
    </header>
    <RefreshMessages />
    {draft && !isDraftStored(settings.repo, path) && <p role="alert" class="error">Could not keep this draft on your phone. Free storage space or check browser storage settings.</p>}
    {!editing && (message || draft) && <p role="status" class="draft-indicator">{message || `This ${kind} has an unsaved draft.`}</p>}
    {!editing && relocatedPath && <button class="secondary-button" onClick={() => onOpen(relocatedPath)}>Open moved note</button>}
    {draft?.conflict ? <ConflictScreen
      draft={{ ...draft, conflict: draft.conflict }}
      onDraft={writeDraft}
      onSave={() => void save()}
      onDiscard={() => setConfirmDiscard(true)}
      saving={saving}
    /> : editing ? <>
      <label class="editor-label" for="note-text">{textLabel}</label>
      <div class="edit-actions">
        <button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button class="secondary-button" onClick={() => { setEditing(false); setMessage(''); }} disabled={saving}>Preview</button>
        {draft && <button class="secondary-button" onClick={() => setConfirmDiscard(true)} disabled={saving}>Discard draft</button>}
      </div>
      <textarea ref={editor} id="note-text" aria-label={textLabel} value={displayText.replace(/\r\n?/g, '\n')} onInput={event => persist(event.currentTarget.value)} />
      {message && <p role="status">{message}</p>}
    </> : <>
      {draft && !deleted && <div class="note-actions">
        <button class="secondary-button" onClick={() => setConfirmDiscard(true)} disabled={saving}>Discard draft</button>
      </div>}
      {deleted && <div class="deleted-actions">
        <button onClick={() => void saveDeletedAsNew()} disabled={saving}>Save draft as new note</button>
        <button class="secondary-button" onClick={() => setConfirmDiscard(true)} disabled={saving}>Discard draft</button>
      </div>}
      {rendered?.source === displayText
        ? <article key={rendered.version} ref={article} class="markdown-body" onClick={onArticleClick} dangerouslySetInnerHTML={{ __html: rendered.content }} />
        : <p role="status">Rendering {kind}…</p>}
      {draft && <div class="tick-save-bar"><button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div>}
    </>}
    {confirmDiscard && <DiscardDraftDialog onConfirm={() => void discard()} onCancel={() => setConfirmDiscard(false)} />}
  </main>;
}
