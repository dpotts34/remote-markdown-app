import { useState } from 'preact/hooks';
import type { NoteFile } from '../files/file-list';
import { createDraft, saveNewDraft, titleProblem, type CreateSaveResult } from '../edit/create-note';
import { readDraft, writeDraft } from '../edit/drafts';
import { failureMessage } from '../session/failures';
import type { SavedSettings } from '../session/settings';

interface Props {
  settings: SavedSettings;
  files: NoteFile[];
  folder: string;
  title?: string;
  onBack(): void;
  onSaved(path: string, sha: string): void;
}

function existingTitle(files: NoteFile[], folder: string, title: string): boolean {
  const expected = title.normalize('NFC').toLowerCase();
  const prefix = folder ? `${folder}/` : '';
  return files.some(file => {
    if ((file.type !== 'blob' && file.type !== 'tree') || !file.path.startsWith(prefix)) return false;
    const rest = file.path.slice(prefix.length);
    if (rest.includes('/')) return false;
    const name = file.type === 'tree' ? rest : rest.replace(/\.md$/i, '');
    return name.normalize('NFC').toLowerCase() === expected;
  });
}

export function CreateNoteScreen({ settings, files, folder: initialFolder, title: initialTitle, onBack, onSaved }: Props) {
  const [folder, setFolder] = useState(initialFolder);
  const [title, setTitle] = useState(initialTitle ?? '');
  const [draftPath, setDraftPath] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const folders = [...new Set(['', initialFolder, ...files.filter(file => file.type === 'tree').map(file => file.path)])].sort((a, b) => a.localeCompare(b));
  const problem = titleProblem(title);
  const duplicate = !problem && existingTitle(files, folder, title);

  function startEditing() {
    const path = `${folder ? `${folder}/` : ''}${title}.md`;
    const draft = createDraft(settings.repo, path);
    const starting = draft.text ? draft : { ...draft, text };
    setStorageError(!writeDraft(starting));
    setDraftPath(path);
    setText(starting.text);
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
    setConflicted(false);
    setMessage('Saving…');
    let result: CreateSaveResult;
    try {
      result = await saveNewDraft(draft, settings.token, onSaved);
    } catch (error) {
      setMessage(failureMessage(error, 'save'));
      setSaving(false);
      return;
    }
    if (result.type === 'saved') {
      const latest = readDraft(settings.repo, draftPath);
      setMessage(latest ? 'Saved. Newer edits are still a draft.' : 'Saved.');
      if (!latest) onBack();
    } else if (result.type === 'conflict') {
      setConflicted(true);
      setMessage('That path was created elsewhere. Your draft is safe; choose another name.');
    } else setMessage(failureMessage(result.error, 'save'));
    setSaving(false);
  }

  if (draftPath) return <main class="panel note-panel">
    <header class="screen-header note-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><h1>{title}</h1></header>
    <p class="draft-indicator">New note draft</p>
    <label class="editor-label" for="note-text">Note text</label>
    <div class="edit-actions"><button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div>
    <textarea id="note-text" aria-label="Note text" value={text} onInput={event => persist((event.currentTarget as HTMLTextAreaElement).value)} />
    {storageError && <p role="alert" class="error">Could not keep this draft on your phone. Free storage space or check browser storage settings.</p>}
    {message && <p role="status">{message}</p>}
    {conflicted && <button class="secondary-button" onClick={() => setDraftPath('')}>Choose another name</button>}
  </main>;

  return <main class="panel note-panel">
    <header class="screen-header note-header"><button class="back-button" onClick={onBack} aria-label="Back">‹</button><h1>New note</h1></header>
    <label class="create-folder-label" for="create-folder">Folder</label>
    <select id="create-folder" aria-label="Folder" value={folder} onChange={event => setFolder((event.currentTarget as HTMLSelectElement).value)}>
      {folders.map(value => <option value={value}>{value || 'Notes repository'}</option>)}
    </select>
    <label class="create-title-label" for="create-title">Title<input id="create-title" aria-label="Title" value={title} onInput={event => setTitle((event.currentTarget as HTMLInputElement).value)} /></label>
    <p class="small-note">Use a plain name. Avoid / \\ : * ? " &lt; &gt; | # ^ [ ], control characters, and names starting or ending with a dot or space. Windows also reserves names like CON and COM1. The filename, including .md, must be at most 255 bytes.</p>
    {!title && <p class="small-note">Enter a title before creating a note.</p>}
    {problem && title && <p role="alert" class="error">{problem}</p>}
    {duplicate && <p role="alert" class="error">A file with this name is already in this folder, even with different capital letters or Unicode spelling.</p>}
    <button onClick={startEditing} disabled={Boolean(problem || duplicate)}>Create note</button>
  </main>;
}
