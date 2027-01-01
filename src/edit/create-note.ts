import { getFile, GitHubError, putFile } from '../github/api';
import { hashText, readDraft, removeDraft, restoreLineEndings, updateDraft, type NoteDraft } from './drafts';
import { runExclusiveSave, saveDraft, saveDraftWhileLocked } from './save';

export function titleProblem(title: string): string {
  if (!title.trim()) return 'Enter a title.';
  if (/[\\/:*?"<>|#^\[\]]/.test(title)) return 'Avoid / \\ : * ? " < > | # ^ [ and ]; those characters break links or filenames.';
  if (/\p{Cc}/u.test(title)) return 'Control characters cannot be used in a filename.';
  if (/^[. ]|[. ]$/.test(title)) return 'A title cannot start or end with a dot or space.';
  if (/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\..*)?$/i.test(title)) return 'Windows reserves names like CON, NUL, COM1, and LPT1.';
  if (new TextEncoder().encode(`${title}.md`).byteLength > 255) return 'This title is too long; the filename must fit within 255 bytes including .md.';
  return '';
}

export function createDraft(repo: string, path: string): NoteDraft {
  const existing = readDraft(repo, path);
  if (existing) return existing;
  return { repo, path, text: '', baseText: '', baseSha: null, sha: '' };
}

export type CreateSaveResult = 'saved' | 'conflict' | 'failed';

export interface SaveNewDraftOptions {
  fromDeleted?: boolean;
}

export function saveNewDraft(
  draft: NoteDraft,
  token: string,
  addFile: (path: string, sha: string) => void,
  options: SaveNewDraftOptions = {},
): Promise<CreateSaveResult> {
  if (draft.baseSha !== null && !options.fromDeleted) {
    return saveDraft(draft, token, addFile).then(result =>
      result.type === 'saved' || result.type === 'unchanged' ? 'saved' : result.type === 'conflict' ? 'conflict' : 'failed');
  }
  return runExclusiveSave(draft.repo, draft.path, () => performCreateSave(draft, token, addFile, options));
}

async function performCreateSave(
  draft: NoteDraft,
  token: string,
  addFile: (path: string, sha: string) => void,
  options: SaveNewDraftOptions,
): Promise<CreateSaveResult> {
  const latest = readDraft(draft.repo, draft.path) ?? draft;
  const working = options.fromDeleted ? { ...latest, baseSha: null, sha: '' } : latest;
  const editorText = working.text;
  const sentText = restoreLineEndings(working.baseText, editorText);
  const [owner, repo] = working.repo.split('/');
  if (working.lastSentHash) {
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (await hashText(current.text) === working.lastSentHash) {
        const rebased = updateDraft(working.repo, working.path, {
          baseText: current.text,
          baseSha: current.sha,
          sha: current.sha,
          lastSentHash: undefined,
        });
        if (!rebased) return 'failed';
        const result = await saveDraftWhileLocked(rebased, token, addFile);
        return result.type === 'saved' || result.type === 'unchanged' ? 'saved' : result.type === 'conflict' ? 'conflict' : 'failed';
      }
      return 'conflict';
    } catch (error) {
      if (!(error instanceof GitHubError && error.status === 404)) return 'failed';
    }
  }

  const sentHash = await hashText(sentText);
  updateDraft(working.repo, working.path, { lastSentHash: sentHash });
  let sha: string;
  try {
    sha = (await putFile(owner, repo, working.path, token, null, sentText)).content.sha;
  } catch (error) {
    if (error instanceof GitHubError && ![409, 422].includes(error.status)) return 'failed';
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (current.text !== sentText) return error instanceof GitHubError ? 'conflict' : 'failed';
      sha = current.sha;
    } catch {
      return 'failed';
    }
  }
  addFile(working.path, sha);
  const currentDraft = readDraft(working.repo, working.path);
  if (currentDraft?.text === editorText) removeDraft(working.repo, working.path);
  else if (currentDraft) updateDraft(working.repo, working.path, { baseText: sentText, baseSha: sha, sha, lastSentHash: undefined });
  return 'saved';
}
