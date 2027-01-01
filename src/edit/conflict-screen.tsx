import { useState } from 'preact/hooks';
import type { NoteDraft } from './drafts';
import { combineLines } from './merge';

interface Props {
  draft: NoteDraft;
  onDraft(draft: NoteDraft): void;
  onSave(): void;
  onDiscard(): void;
  saving: boolean;
}

export function ConflictScreen({ draft, onDraft, onSave, onDiscard, saving }: Props) {
  const conflict = draft.conflict;
  const currentText = conflict?.currentText ?? '';
  const unknownBase = draft.baseSha === null || draft.baseSha !== draft.sha;
  const merge = combineLines(draft.baseText, conflict?.draftText ?? draft.text, currentText);
  const parts = unknownBase ? [{ start: 0, end: 1, yours: conflict?.draftText ?? draft.text, theirs: currentText, yoursContext: conflict?.draftText ?? draft.text, theirsContext: currentText }] : merge.conflicts;
  const choices = conflict?.choices ?? parts.map(() => null);
  const [editing, setEditing] = useState(choices.includes('edit'));
  const decided = editing || choices.length === 0 || choices.every(choice => choice !== null);


  function choose(index: number, choice: 'yours' | 'theirs' | 'both') {
    if (editing && !window.confirm('Replace your whole-result edits with this choice?')) return;
    setEditing(false);
    const next = choices.map((current, choiceIndex) => choiceIndex !== index && current === 'edit' ? null : current);
    next[index] = choice;
    const selected = combineLines(draft.baseText, conflict?.draftText ?? draft.text, currentText);
    const selectedParts = unknownBase ? [{ start: 0, end: 1, yours: conflict?.draftText ?? draft.text, theirs: currentText }] : selected.conflicts;
    const lineParts = selected.text.match(/[^\r\n]*?(?:\r\n|\r|\n|$)/g)?.filter(Boolean) ?? [];
    let text = selected.text;
    for (let i = selectedParts.length - 1; i >= 0; i--) {
      const part = selectedParts[i];
      const value = next[i] === 'theirs' ? part.theirs : next[i] === 'both' ? part.yours + (part.yours && part.theirs && !/[\r\n]$/.test(part.yours) ? '\n' : '') + part.theirs : part.yours;
      if (unknownBase) text = value;
      else lineParts.splice(part.start, part.end - part.start, value);
    }
    if (!unknownBase) text = lineParts.join('');
    onDraft({ ...draft, text, conflict: { ...conflict!, draftText: conflict?.draftText ?? draft.text, choices: next } });
  }

  function updateText(text: string) {
    setEditing(true);
    onDraft({ ...draft, text, conflict: { ...conflict!, draftText: conflict?.draftText ?? draft.text, choices: choices.map(() => 'edit') } });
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
        <button onClick={() => choose(index, 'yours')} aria-pressed={choices[index] === 'yours'}>Keep yours</button>
        <button onClick={() => choose(index, 'theirs')} aria-pressed={choices[index] === 'theirs'}>Keep GitHub</button>
        <button onClick={() => choose(index, 'both')} aria-pressed={choices[index] === 'both'}>Keep both</button>
      </div>
    </section>)}
    <label class="editor-label" for="resolved-note">Edit the whole result</label>
    <textarea id="resolved-note" aria-label="Combined note text" value={draft.text} onInput={event => updateText((event.currentTarget as HTMLTextAreaElement).value)} />
    <div class="edit-actions">
      <button onClick={onSave} disabled={saving || !decided}>{saving ? 'Saving…' : 'Save resolved note'}</button>
      <button class="secondary-button" onClick={onDiscard} disabled={saving}>Discard draft</button>
    </div>
  </section>;
}
