import { getFile } from '../github/api';
import { combineLines } from './merge';
import { readDraft, restoreLineEndings, writeDraft } from './drafts';
import { failedSave, performSave, runExclusiveSave, type SaveResult, type UpdateFileSha } from './save';

const MAX_ATTEMPTS = 4;

export interface ResolveSaveResult {
  result: SaveResult;
  combined: boolean;
}

/**
 * Saves the stored draft. If GitHub has a newer version, combines the two and tries again, or stores the conflict.
 * The draft is read and rewritten without a pause in between, so text typed meanwhile is always included.
 */
export function saveResolvingConflicts(repo: string, path: string, token: string, updateFileSha: UpdateFileSha): Promise<ResolveSaveResult> {
  return runExclusiveSave(repo, path, async () => {
    const [owner, name] = repo.split('/');
    let combined = false;
    let draft = readDraft(repo, path);
    if (!draft) return { result: { type: 'unchanged' }, combined };
    if (draft.conflict) {
      const { currentText, currentSha } = draft.conflict;
      draft = { ...draft, baseText: currentText, baseSha: currentSha, sha: currentSha, conflict: undefined, lastSentHash: undefined };
      writeDraft(draft);
    }
    for (let attempt = 1; ; attempt++) {
      const result = await performSave(draft, token, updateFileSha);
      if (result.type !== 'outdated' || attempt === MAX_ATTEMPTS) return { result, combined };
      let current: { text: string; sha: string };
      try {
        current = await getFile(owner, name, path, token);
      } catch (error) {
        return { result: failedSave(error), combined };
      }
      const latest = readDraft(repo, path);
      if (!latest) return { result: { type: 'unchanged' }, combined };
      const baseKnown = latest.baseSha !== null && latest.baseSha === latest.sha;
      const draftText = baseKnown ? restoreLineEndings(latest.baseText, latest.text) : latest.text;
      const merged = baseKnown ? combineLines(latest.baseText, draftText, current.text) : null;
      if (!merged || merged.conflicts.length) {
        const choices = merged ? merged.conflicts.map(() => null) : [null];
        writeDraft({ ...latest, conflict: { currentText: current.text, currentSha: current.sha, draftText, choices } });
        return { result, combined };
      }
      combined = true;
      draft = { ...latest, text: merged.text, baseText: current.text, baseSha: current.sha, sha: current.sha, lastSentHash: undefined };
      writeDraft(draft);
    }
  });
}
