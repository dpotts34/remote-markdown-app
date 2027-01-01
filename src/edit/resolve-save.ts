import { getFile, GitHubError } from '../github/api';
import { combineLines } from './merge';
import { readDraft, restoreLineEndings, writeDraft, type NoteDraft } from './drafts';
import { saveDraft, type SaveResult, type UpdateFileSha } from './save';

export interface ResolveSaveResult {
  result: SaveResult;
  draft: NoteDraft;
  combined: boolean;
}

export async function saveResolvingConflicts(draft: NoteDraft, token: string, updateFileSha: UpdateFileSha): Promise<ResolveSaveResult> {
  let working = readDraft(draft.repo, draft.path) ?? draft;
  if (working.conflict) {
    working = {
      ...working,
      baseText: working.conflict.currentText,
      baseSha: working.conflict.currentSha,
      sha: working.conflict.currentSha,
      conflict: undefined,
      lastSentHash: undefined,
    };
    writeDraft(working);
  }
  let result: SaveResult = { type: 'failed' };
  let combined = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    result = await saveDraft(working, token, updateFileSha);
    if (result.type !== 'conflict') break;
    const [owner, repo] = working.repo.split('/');
    let current: { text: string; sha: string };
    try {
      current = await getFile(owner, repo, working.path, token);
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) result = { type: 'deleted' };
      else if (error instanceof GitHubError && error.kind === 'forbidden') result = { type: 'permission' };
      else result = { type: 'failed', error };
      break;
    }
    const latest = readDraft(working.repo, working.path) ?? working;
    if (latest.baseSha === null || latest.baseSha !== latest.sha) {
      const unresolved: NoteDraft = { ...latest, conflict: {
        currentText: current.text,
        currentSha: current.sha,
        draftText: latest.text,
        choices: [null],
      } };
      writeDraft(unresolved);
      working = unresolved;
      break;
    }
    const merged = combineLines(latest.baseText, restoreLineEndings(latest.baseText, latest.text), current.text);
    if (merged.conflicts.length) {
      const unresolved: NoteDraft = { ...latest, conflict: {
        currentText: current.text,
        currentSha: current.sha,
        draftText: latest.text,
        choices: merged.conflicts.map(() => null),
      } };
      writeDraft(unresolved);
      working = unresolved;
      break;
    }
    combined = true;
    working = { ...latest, text: merged.text, baseText: current.text, baseSha: current.sha, sha: current.sha, conflict: undefined, lastSentHash: undefined };
    writeDraft(working);
  }
  return { result, draft: working, combined };
}
