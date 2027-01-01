import { getFile, GitHubError, putFile } from '../github/api';
import { hashText, readDraft, removeDraft, restoreLineEndings, updateDraft, type NoteDraft } from './drafts';

export interface SavedCommit {
  sha: string;
  parentSha: string;
}

export type UpdateFileSha = (path: string, sha: string, commit?: SavedCommit) => void;

export type SaveResult =
  | { type: 'unchanged' }
  | { type: 'saved'; text: string; sha: string }
  | { type: 'outdated' }
  | { type: 'deleted' }
  | { type: 'permission' }
  | { type: 'rejected' }
  | { type: 'failed'; error: unknown };

const runningSaves = new Map<string, Promise<unknown>>();

function saveKey(repo: string, path: string): string {
  return `${encodeURIComponent(repo)}:${encodeURIComponent(path)}`;
}

export async function waitForRunningSave(repo: string, path: string): Promise<void> {
  await runningSaves.get(saveKey(repo, path))?.then(() => undefined, () => undefined);
}

/** Runs one save per note at a time. Later ones wait, and must read the draft again when they start. */
export function runExclusiveSave<T>(repo: string, path: string, operation: () => Promise<T>): Promise<T> {
  const id = saveKey(repo, path);
  const previous = runningSaves.get(id);
  const result = previous ? previous.then(operation, operation) : operation();
  runningSaves.set(id, result);
  const finished = () => {
    if (runningSaves.get(id) === result) runningSaves.delete(id);
  };
  void result.then(finished, finished);
  return result;
}

export function failedSave(error: unknown): SaveResult {
  if (error instanceof GitHubError && error.status === 404) return { type: 'deleted' };
  if (error instanceof GitHubError && error.kind === 'forbidden') return { type: 'permission' };
  return { type: 'failed', error };
}

function saved(draft: NoteDraft, text: string, sha: string, updateFileSha: UpdateFileSha, commit?: SavedCommit): SaveResult {
  updateFileSha(draft.path, sha, commit);
  const latest = readDraft(draft.repo, draft.path);
  if (latest?.text === draft.text) removeDraft(draft.repo, draft.path);
  else if (latest) updateDraft(draft.repo, draft.path, { baseText: text, baseSha: sha, sha, lastSentHash: undefined });
  return { type: 'saved', text, sha };
}

/** Saves a draft against the version it started from. Call it inside `runExclusiveSave`. */
export async function performSave(draft: NoteDraft, token: string, updateFileSha: UpdateFileSha, retried = false): Promise<SaveResult> {
  if (draft.baseSha !== draft.sha) return { type: 'outdated' };
  let working = draft;
  let serialized = restoreLineEndings(working.baseText, working.text);
  const [owner, repo] = working.repo.split('/');

  if (working.lastSentHash) {
    // An earlier save got no answer, so GitHub may already have what was sent then.
    let current: { text: string; sha: string };
    try {
      current = await getFile(owner, repo, working.path, token);
    } catch (error) {
      return failedSave(error);
    }
    if (current.sha !== working.sha) {
      if (await hashText(current.text) !== working.lastSentHash) return { type: 'outdated' };
      const base = { baseText: current.text, baseSha: current.sha, sha: current.sha, lastSentHash: undefined };
      const latest = updateDraft(working.repo, working.path, base);
      working = { ...working, text: latest?.text ?? working.text, ...base };
      serialized = restoreLineEndings(working.baseText, working.text);
      if (serialized === current.text) return saved(working, current.text, current.sha, updateFileSha);
    }
  }
  if (serialized === working.baseText) {
    if (readDraft(working.repo, working.path)?.text === working.text) removeDraft(working.repo, working.path);
    return { type: 'unchanged' };
  }

  updateDraft(working.repo, working.path, { lastSentHash: await hashText(serialized) });
  try {
    const response = await putFile(owner, repo, working.path, token, working.sha, serialized);
    const parentSha = response.commit?.parents?.[0]?.sha;
    return saved(working, serialized, response.content.sha, updateFileSha, response.commit && parentSha ? { sha: response.commit.sha, parentSha } : undefined);
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'forbidden') return { type: 'permission' };
    if (!(error instanceof GitHubError) || ![404, 409, 422].includes(error.status)) return { type: 'failed', error };
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (current.text === serialized) return saved(working, current.text, current.sha, updateFileSha);
      if (current.sha !== working.sha) return { type: 'outdated' };
    } catch (readError) {
      return failedSave(readError);
    }
    if (error.status === 422) return { type: 'rejected' };
    if (error.status === 404) return { type: 'permission' };
    // Another commit landed at the same moment without touching this note.
    return retried ? { type: 'failed', error } : performSave({ ...working, lastSentHash: undefined }, token, updateFileSha, true);
  }
}
