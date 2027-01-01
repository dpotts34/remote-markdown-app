import { useState } from 'preact/hooks';
import { ConfirmDialog } from '../screens/confirm-dialog';
import { hasKnownBase, type DraftConflict, type NoteDraft } from './drafts';
import { combineLines } from './merge';

interface Props {
  draft: NoteDraft & { conflict: DraftConflict };
  onDraft(draft: NoteDraft): void;
  onSave(): void;
  onDiscard(): void;
  saving: boolean;
}

export function ConflictScreen({ draft, onDraft, onSave, onDiscard, saving }: Props) {
  const { conflict } = draft;
  const { choices, draftText, currentText } = conflict;
  const unknownBase = !hasKnownBase(draft);
  const merge = combineLines(draft.baseText, draftText, currentText);
  const parts = unknownBase
    ? [{ start: 0, end: 1, yours: draftText, theirs: currentText, yoursContext: draftText, theirsContext: currentText }]
    : merge.conflicts;
  const [editing, setEditing] = useState(choices.includes('edit'));
  const [replacement, setReplacement] = useState<{ index: number; choice: 'yours' | 'theirs' | 'both' } | null>(null);
  const decided = editing || choices.every(choice => choice !== null);

  function choose(index: number, choice: 'yours' | 'theirs' | 'both') {
    setEditing(false);
    setReplacement(null);
    const next = choices.map((current, at) => at === index ? choice : current === 'edit' ? null : current);
    const newline = currentText.includes('\r\n') ? '\r\n' : '\n';
    const resolved = parts.map((part, at) => {
      if (next[at] === 'theirs') return part.theirs;
      if (next[at] !== 'both') return part.yours;
      return part.yours + (part.yours && part.theirs && !/[\r\n]$/.test(part.yours) ? newline : '') + part.theirs;
    });
    let text = resolved[0];
    if (!unknownBase) {
      const lines = merge.text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
      for (let at = parts.length - 1; at >= 0; at--) lines.splice(parts[at].start, parts[at].end - parts[at].start, resolved[at]);
      text = lines.join('');
    }
    onDraft({ ...draft, text, conflict: { ...conflict, choices: next } });
  }

  function ask(index: number, choice: 'yours' | 'theirs' | 'both') {
    if (editing) setReplacement({ index, choice });
    else choose(index, choice);
  }

  function updateText(text: string) {
    setEditing(true);
    onDraft({ ...draft, text, conflict: { ...conflict, choices: choices.map(() => 'edit') } });
  }

  return <section class="conflict-panel" aria-label="Resolve note changes">
    <h2>Resolve changes</h2>
    <p role="status">{unknownBase ? 'The original version is unavailable. Compare both full versions.' : "Your changes and GitHub's version overlap. Choose what to keep for each part."}</p>
    {parts.map((part, index) => <section class="conflict-part" key={`${part.start}-${index}`}>
      <h3>Part {index + 1}</h3>
      <div class="conflict-versions">
        <div><strong>Yours</strong><pre>{part.yoursContext || '(nothing)'}</pre></div>
        <div><strong>From GitHub</strong><pre>{part.theirsContext || '(nothing)'}</pre></div>
      </div>
      <div class="conflict-actions">
        <button onClick={() => ask(index, 'yours')} aria-pressed={choices[index] === 'yours'}>Keep yours</button>
        <button onClick={() => ask(index, 'theirs')} aria-pressed={choices[index] === 'theirs'}>Keep GitHub</button>
        <button onClick={() => ask(index, 'both')} aria-pressed={choices[index] === 'both'}>Keep both</button>
      </div>
    </section>)}
    <label class="editor-label" for="resolved-note">Edit the whole result</label>
    <textarea id="resolved-note" aria-label="Combined note text" value={draft.text.replace(/\r\n?/g, '\n')} onInput={event => updateText(event.currentTarget.value)} />
    <div class="edit-actions">
      <button onClick={onSave} disabled={saving || !decided}>{saving ? 'Saving…' : 'Save resolved note'}</button>
      <button class="secondary-button" onClick={onDiscard} disabled={saving}>Discard draft</button>
    </div>
    {replacement && <ConfirmDialog title="Replace your edits?" confirm="Replace my edits" cancel="Keep my edits" onConfirm={() => choose(replacement.index, replacement.choice)} onCancel={() => setReplacement(null)}>
      <p>This choice replaces the text you edited by hand.</p>
    </ConfirmDialog>}
  </section>;
}
