import { getFile, GitHubError, putFile } from '../github/api';
import { hashText, readDraft, removeDraft, restoreLineEndings, updateDraft, type NoteDraft } from './drafts';

export type SaveResult =
  | { type: 'unchanged' }
  | { type: 'saved'; text: string; sha: string; sentText: string }
  | { type: 'conflict' }
  | { type: 'deleted' }
  | { type: 'permission' }
  | { type: 'rejected' }
  | { type: 'failed'; error?: unknown };

export type UpdateFileSha = (path: string, sha: string, commit?: { sha: string; parentSha: string }) => void;

const runningSaves = new Map<string, Promise<unknown>>();
const runningDraftSaves = new Map<string, Promise<SaveResult>>();

function saveKey(repo: string, path: string): string {
  return `${encodeURIComponent(repo)}:${encodeURIComponent(path)}`;
}

export async function waitForRunningSave(repo: string, path: string): Promise<void> {
  await runningSaves.get(saveKey(repo, path))?.then(() => undefined, () => undefined);
}

export function runExclusiveSave<T>(repo: string, path: string, operation: () => Promise<T>): Promise<T> {
  const id = saveKey(repo, path);
  const previous = runningSaves.get(id);
  const result = previous ? previous.then(operation, operation) : operation();
  runningSaves.set(id, result);
  void result.then(() => {
    if (runningSaves.get(id) === result) runningSaves.delete(id);
  }, () => {
    if (runningSaves.get(id) === result) runningSaves.delete(id);
  });
  return result;
}

export function saveDraft(draft: NoteDraft, token: string, updateFileSha: UpdateFileSha): Promise<SaveResult> {
  const id = saveKey(draft.repo, draft.path);
  const running = runningDraftSaves.get(id);
  if (running) return running;
  const result = runExclusiveSave(draft.repo, draft.path, () => performSave(draft, token, updateFileSha));
  runningDraftSaves.set(id, result);
  void result.then(() => {
    if (runningDraftSaves.get(id) === result) runningDraftSaves.delete(id);
  }, () => {
    if (runningDraftSaves.get(id) === result) runningDraftSaves.delete(id);
  });
  return result;
}

export function saveDraftWhileLocked(draft: NoteDraft, token: string, updateFileSha: UpdateFileSha): Promise<SaveResult> {
  return performSave(draft, token, updateFileSha);
}

function saved(draft: NoteDraft, text: string, sha: string, sentText: string, updateFileSha: UpdateFileSha, commit?: { sha: string; parentSha: string }): SaveResult {
  updateFileSha(draft.path, sha, commit);
  const latest = readDraft(draft.repo, draft.path);
  if (latest?.text === sentText) {
    removeDraft(draft.repo, draft.path);
  } else if (latest) {
    updateDraft(draft.repo, draft.path, { baseText: text, baseSha: sha, sha, lastSentHash: undefined });
  }
  return { type: 'saved', text, sha, sentText };
}

async function performSave(draft: NoteDraft, token: string, updateFileSha: UpdateFileSha, retryUnchanged409 = true): Promise<SaveResult> {
  if (draft.baseSha !== draft.sha) return { type: 'conflict' };
  let working = draft;
  let serialized = restoreLineEndings(working.baseText, working.text);
  if (serialized === working.baseText && !working.lastSentHash) {
    removeDraft(working.repo, working.path);
    return { type: 'unchanged' };
  }
  const [owner, repo] = working.repo.split('/');
  if (working.lastSentHash) {
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (await hashText(current.text) === working.lastSentHash) {
        const latest = updateDraft(working.repo, working.path, {
          baseText: current.text,
          baseSha: current.sha,
          sha: current.sha,
          lastSentHash: undefined,
        });
        working = { ...working, text: latest?.text ?? working.text, baseText: current.text, baseSha: current.sha, sha: current.sha, lastSentHash: undefined };
        serialized = restoreLineEndings(working.baseText, working.text);
        if (serialized === current.text) return saved(working, current.text, current.sha, working.text, updateFileSha);
      }
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return { type: 'deleted' };
      if (error instanceof GitHubError && error.kind === 'forbidden') return { type: 'permission' };
      return { type: 'failed', error };
    }
  }
  const sentHash = await hashText(serialized);
  updateDraft(working.repo, working.path, { lastSentHash: sentHash });
  working = { ...working, lastSentHash: sentHash };
  try {
    const response = await putFile(owner, repo, working.path, token, working.sha, serialized);
    const commit = (response as typeof response & { commit?: { sha: string; parents: Array<{ sha: string }> } }).commit;
    return saved(working, serialized, response.content.sha, working.text, updateFileSha, commit?.sha && commit.parents[0]?.sha
      ? { sha: commit.sha, parentSha: commit.parents[0].sha }
      : undefined);
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'forbidden') return { type: 'permission' };
    if (!(error instanceof GitHubError) || ![404, 409, 422].includes(error.status)) return { type: 'failed', error };
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (current.text === serialized) return saved(working, current.text, current.sha, working.text, updateFileSha);
      if (error.status === 409 && working.lastSentHash && await hashText(current.text) === working.lastSentHash) {
        const latest = updateDraft(working.repo, working.path, {
          baseText: current.text,
          baseSha: current.sha,
          sha: current.sha,
          lastSentHash: undefined,
        });
        const rebased = { ...working, text: latest?.text ?? working.text, baseText: current.text, baseSha: current.sha, sha: current.sha, lastSentHash: undefined };
        return performSave(rebased, token, updateFileSha);
      }
      if (current.sha !== working.sha) return { type: 'conflict' };
      if (error.status === 409 && retryUnchanged409) return performSave(working, token, updateFileSha, false);
      if (error.status === 422) return { type: 'rejected' };
      return { type: 'permission' };
    } catch (readError) {
      if (readError instanceof GitHubError && readError.status === 404) return { type: 'deleted' };
      if (readError instanceof GitHubError && readError.kind === 'forbidden') return { type: 'permission' };
      return { type: 'failed', error: readError };
    }
  }
}
