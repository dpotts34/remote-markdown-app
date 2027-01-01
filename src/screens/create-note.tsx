import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { UpdateFileSha } from '../edit/save';
import { isHidden, type NoteFile } from '../files/file-list';
import { titleOf } from '../files/paths';
import { createDraft, saveNewDraft, titleProblem, type CreateSaveResult } from '../edit/create-note';
import { readDraft, removeDraft, writeDraft } from '../edit/drafts';
import { failureMessage } from '../session/failures';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  folder: string;
  title?: string;
  onBack(): void;
  onSaved: UpdateFileSha;
  currentFiles(): Promise<NoteFile[]>;
}

function nameTaken(files: NoteFile[], path: string): boolean {
  const expected = path.normalize('NFC').toLowerCase();
  return files.some(file => file.path.normalize('NFC').toLowerCase() === expected);
}

export function CreateNoteScreen({ settings, files, currentFiles, folder: initialFolder, title: initialTitle, onBack, onSaved }: Props) {
  const [folder, setFolder] = useState(initialFolder);
  const [title, setTitle] = useState(initialTitle ?? '');
  const savedDraft = initialTitle ? readDraft(settings.repo, `${initialFolder ? `${initialFolder}/` : ''}${initialTitle}.md`) : null;
  const existingDraft = savedDraft?.baseSha === null && savedDraft.sha === '' ? savedDraft : null;
  const [draftPath, setDraftPath] = useState(existingDraft?.path ?? '');
  const [text, setText] = useState(existingDraft?.text ?? '');
  const [renameFrom, setRenameFrom] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [taken, setTaken] = useState(existingDraft !== null && nameTaken(files, existingDraft.path));
  const editor = useRef<HTMLTextAreaElement>(null);
  const focusEditor = useRef(false);
  useLayoutEffect(() => {
    if (focusEditor.current) editor.current?.focus();
    focusEditor.current = false;
  }, [draftPath]);
  const allFolders = [...new Set(['', initialFolder, ...files.filter(file => file.type === 'tree' && (settings.showHidden || !isHidden(file.path))).map(file => file.path)])];
  const folders = [initialFolder, ...allFolders.filter(value => value !== initialFolder).sort((a, b) => a.localeCompare(b))];
  const problem = titleProblem(title);
  const targetPath = `${folder ? `${folder}/` : ''}${title}.md`;
  const duplicateDraft = !problem && readDraft(settings.repo, targetPath) !== null;
  const duplicate = !problem && nameTaken(files, targetPath);

  function startEditing() {
    const draft = createDraft(settings.repo, targetPath);
    const starting = draft.text ? draft : { ...draft, text };
    const stored = writeDraft(starting);
    setStorageError(!stored);
    if (!stored) return;
    if (renameFrom) {
      removeDraft(settings.repo, renameFrom);
      setRenameFrom('');
    }
    focusEditor.current = true;
    setDraftPath(targetPath);
    setText(starting.text);
    setTaken(false);
    setMessage('');
  }

  function persist(next: string) {
    const draft = readDraft(settings.repo, draftPath);
    if (!draft) return;
    setStorageError(!writeDraft({ ...draft, text: next }));
    setText(next);
  }

  async function save() {
    const draft = readDraft(settings.repo, draftPath);
    if (!draft || saving) return;
    setSaving(true);
    setTaken(false);
    setMessage('Saving…');
    let result: CreateSaveResult;
    try {
      // After a lost reply, a file with this name can be this very note.
      result = draft.lastSentHash === undefined && nameTaken(await currentFiles(), draftPath)
        ? { type: 'name-taken' }
        : await saveNewDraft(draft, settings.token, onSaved);
    } catch (error) {
      setMessage(failureMessage(error, 'save'));
      setSaving(false);
      return;
    }
    if (result.type === 'saved') {
      const latest = readDraft(settings.repo, draftPath);
      setMessage(latest ? 'Saved. Newer edits are still a draft.' : 'Saved.');
    } else if (result.type === 'name-taken') {
      setTaken(true);
      setMessage('That path was created elsewhere. Your draft is safe; choose another name.');
    } else setMessage(failureMessage(result.error, 'save'));
    setSaving(false);
  }

  if (draftPath) return <main class="panel note-panel">
    <header class="screen-header note-header"><button class="back-button" onClick={() => {
      const draft = readDraft(settings.repo, draftPath);
      if (draft && !draft.text) removeDraft(settings.repo, draftPath);
      onBack();
    }} aria-label="Back">‹</button><h1>{title}</h1></header>
    <p class="draft-indicator">New note draft</p>
    <label class="editor-label" for="note-text">Note text</label>
    <div class="edit-actions"><button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button><button class="secondary-button" onClick={() => setConfirmDiscard(true)} disabled={saving}>Discard</button></div>
    <textarea ref={editor} id="note-text" aria-label="Note text" value={text} onInput={event => persist(event.currentTarget.value)} />
    {storageError && <p role="alert" class="error">Could not keep this draft on your phone. Free storage space or check browser storage settings.</p>}
    {message && <p role="status">{message}</p>}
    {taken && <><p role="alert" class="error">This name is now taken. Your draft is safe; choose another name.</p><button class="secondary-button" onClick={() => {
      setRenameFrom(draftPath);
      setTitle(titleOf(draftPath));
      setDraftPath('');
    }}>Choose another name</button></>}
    {confirmDiscard && <div role="dialog" aria-modal="true" aria-labelledby="discard-heading" class="confirm-dialog">
      <h2 id="discard-heading">Discard this draft?</h2>
      <p>This permanently removes the draft from this phone.</p>
      <button class="secondary-button" onClick={() => setConfirmDiscard(false)}>Keep draft</button>
      <button onClick={() => { removeDraft(settings.repo, draftPath); onBack(); }}>Discard draft</button>
    </div>}
  </main>;

  return <main class="panel note-panel">
    <header class="screen-header note-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><h1>New note</h1></header>
    <label class="create-folder-label" for="create-folder">Folder</label>
    <select id="create-folder" aria-label="Folder" value={folder} onChange={event => setFolder((event.currentTarget as HTMLSelectElement).value)}>
      {folders.map(value => <option value={value}>{value || 'Notes repository'}</option>)}
    </select>
    <label class="create-title-label" for="create-title">Title<input id="create-title" aria-label="Title" value={title} onInput={event => setTitle((event.currentTarget as HTMLInputElement).value)} /></label>
    {!title && <p class="small-note">Enter a title before creating a note.</p>}
    {problem && title && <p role="alert" class="error">{problem}</p>}
    {renameFrom && <p role="alert" class="error">This name is now taken. Choose another name.</p>}
    {duplicateDraft && !renameFrom && <p role="alert" class="error">There is already a draft with this name in this folder.</p>}
    {duplicate && !renameFrom && <p role="alert" class="error">A file with this name is already in this folder, even with different capital letters or Unicode spelling.</p>}
    <button onClick={startEditing} disabled={Boolean(problem || duplicate || duplicateDraft)}>Create note</button>
    {renameFrom && <button class="secondary-button" onClick={() => setDraftPath(renameFrom)}>Keep current name</button>}
  </main>;
}
