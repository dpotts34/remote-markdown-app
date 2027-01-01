import { getFile, GitHubError, putFile } from '../github/api';
import { hashText, readDraft, removeDraft, updateDraft, type NoteDraft } from './drafts';
import { saveDraft } from './save';

export function titleProblem(title: string): string {
  if (!title.trim()) return 'Enter a title.';
  if (/[\\/:*?"<>|#^\[\]]/.test(title)) return 'Avoid / \\ : * ? " < > | # ^ [ and ]; those characters break links or filenames.';
  if (/\p{Cc}/u.test(title)) return 'Control characters cannot be used in a filename.';
  if (/^[. ]|[. ]$/.test(title)) return 'A title cannot start or end with a dot or space.';
  if (/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i.test(title)) return 'Windows reserves names like CON, NUL, COM1, and LPT1.';
  if (new TextEncoder().encode(`${title}.md`).byteLength > 255) return 'This title is too long; the filename must fit within 255 bytes including .md.';
  return '';
}

export function createDraft(repo: string, path: string): NoteDraft {
  const existing = readDraft(repo, path);
  if (existing) return existing;
  return { repo, path, text: '', baseText: '', baseSha: null, sha: '' };
}

export type CreateSaveResult = 'saved' | 'conflict' | 'failed';

const runningCreates = new Map<string, Promise<CreateSaveResult>>();

export function saveNewDraft(draft: NoteDraft, token: string, addFile: (path: string, sha: string) => void): Promise<CreateSaveResult> {
  const id = `${encodeURIComponent(draft.repo)}:${encodeURIComponent(draft.path)}`;
  const running = runningCreates.get(id);
  if (running) return running;
  const result = performCreateSave(draft, token, addFile);
  runningCreates.set(id, result);
  void result.then(() => {
    if (runningCreates.get(id) === result) runningCreates.delete(id);
  }, () => {
    if (runningCreates.get(id) === result) runningCreates.delete(id);
  });
  return result;
}

async function performCreateSave(draft: NoteDraft, token: string, addFile: (path: string, sha: string) => void): Promise<CreateSaveResult> {
  if (draft.baseSha !== null) {
    const result = await saveDraft(draft, token, addFile);
    return result.type === 'saved' || result.type === 'unchanged' ? 'saved' : result.type === 'conflict' ? 'conflict' : 'failed';
  }
  const sentText = readDraft(draft.repo, draft.path)?.text ?? draft.text;
  const sentHash = await hashText(sentText);
  updateDraft(draft.repo, draft.path, { lastSentHash: sentHash });
  const [owner, repo] = draft.repo.split('/');
  let sha: string;
  try {
    sha = (await putFile(owner, repo, draft.path, token, null, sentText)).content.sha;
  } catch (error) {
    if (error instanceof GitHubError && ![409, 422].includes(error.status)) return 'failed';
    try {
      const current = await getFile(owner, repo, draft.path, token);
      if (current.text === sentText) sha = current.sha;
      else return error instanceof GitHubError ? 'conflict' : 'failed';
    } catch {
      return 'failed';
    }
  }
  addFile(draft.path, sha);
  const latest = readDraft(draft.repo, draft.path);
  if (latest?.text === sentText) removeDraft(draft.repo, draft.path);
  else if (latest) updateDraft(draft.repo, draft.path, { baseText: sentText, baseSha: sha, sha, lastSentHash: undefined });
  return 'saved';
}
