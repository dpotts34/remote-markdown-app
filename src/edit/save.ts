import { getFile, GitHubError, putFile } from '../github/api';
import { hashText, restoreLineEndings, writeDraft, type NoteDraft } from './drafts';

export type SaveResult =
  | { type: 'unchanged' }
  | { type: 'saved'; text: string; sha: string; sentText: string }
  | { type: 'conflict' }
  | { type: 'deleted' }
  | { type: 'permission' }
  | { type: 'rejected' }
  | { type: 'failed' };

export async function saveDraft(draft: NoteDraft, token: string): Promise<SaveResult> {
  let working = draft;
  let serialized = restoreLineEndings(working.baseText, working.text);
  if (serialized === working.baseText) return { type: 'unchanged' };
  const [owner, repo] = working.repo.split('/');
  if (working.lastSentHash) {
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (await hashText(current.text) === working.lastSentHash) {
        working = { ...working, baseText: current.text, sha: current.sha, lastSentHash: undefined };
        writeDraft(working);
        serialized = restoreLineEndings(working.baseText, working.text);
        if (serialized === working.baseText) return { type: 'saved', text: current.text, sha: current.sha, sentText: working.text };
      }
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return { type: 'deleted' };
      if (error instanceof GitHubError && error.status === 403) return { type: 'permission' };
      if (!(error instanceof GitHubError)) return { type: 'failed' };
    }
  }
  const sentHash = await hashText(serialized);
  working = { ...working, lastSentHash: sentHash };
  writeDraft(working);
  try {
    const response = await putFile(owner, repo, working.path, token, working.sha, serialized);
    return { type: 'saved', text: serialized, sha: response.content.sha, sentText: working.text };
  } catch (error) {
    if (error instanceof GitHubError && error.status === 403) return { type: 'permission' };
    if (!(error instanceof GitHubError) || ![404, 409, 422].includes(error.status)) return { type: 'failed' };
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (current.text === serialized) return { type: 'saved', text: current.text, sha: current.sha, sentText: working.text };
      if (error.status === 409 && working.lastSentHash && await hashText(current.text) === working.lastSentHash) {
        working = { ...working, baseText: current.text, sha: current.sha, lastSentHash: undefined };
        writeDraft(working);
        return saveDraft(working, token);
      }
      if (current.sha !== working.sha) return { type: 'conflict' };
      if (error.status === 422) return { type: 'rejected' };
      return { type: 'permission' };
    } catch (readError) {
      if (readError instanceof GitHubError && readError.status === 404) return { type: 'deleted' };
      if (readError instanceof GitHubError && readError.status === 403) return { type: 'permission' };
      return { type: 'failed' };
    }
  }
}
