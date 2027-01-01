import { getFile, GitHubError, putFile } from '../github/api';
import { hashText, readDraft, removeDraft, restoreLineEndings, updateDraft, type NoteDraft } from './drafts';
import { performSave, runExclusiveSave, type SaveResult, type SavedCommit, type UpdateFileSha } from './save';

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

export type CreateSaveResult =
  | { type: 'saved' }
  | { type: 'name-taken' }
  | { type: 'failed'; error: unknown };

export interface SaveNewDraftOptions {
  fromDeleted?: boolean;
}

function saveResult(result: SaveResult): CreateSaveResult {
  if (result.type === 'saved' || result.type === 'unchanged') return { type: 'saved' };
  if (result.type === 'outdated') return { type: 'name-taken' };
  if (result.type === 'failed') return { type: 'failed', error: result.error };
  if (result.type === 'permission') return { type: 'failed', error: new GitHubError(403, '', 'forbidden') };
  if (result.type === 'deleted') return { type: 'failed', error: new GitHubError(404, '', 'not-found') };
  return { type: 'failed', error: new GitHubError(422, '', 'other') };
}

export function saveNewDraft(
  draft: NoteDraft,
  token: string,
  addFile: UpdateFileSha,
  options: SaveNewDraftOptions = {},
): Promise<CreateSaveResult> {
  return runExclusiveSave(draft.repo, draft.path, async () => {
    const latest = readDraft(draft.repo, draft.path) ?? draft;
    return latest.baseSha !== null && !options.fromDeleted
      ? saveResult(await performSave(latest, token, addFile))
      : performCreateSave(latest, token, addFile, options);
  });
}

async function performCreateSave(
  draft: NoteDraft,
  token: string,
  addFile: UpdateFileSha,
  options: SaveNewDraftOptions,
): Promise<CreateSaveResult> {
  const working = options.fromDeleted ? { ...draft, baseSha: null, sha: '' } : draft;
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
        if (!rebased) return { type: 'failed', error: new Error('Could not read the current draft.') };
        return saveResult(await performSave(rebased, token, addFile));
      }
      return { type: 'name-taken' };
    } catch (error) {
      if (!(error instanceof GitHubError && error.kind === 'not-found')) return { type: 'failed', error };
    }
  }

  const sentHash = await hashText(sentText);
  updateDraft(working.repo, working.path, { lastSentHash: sentHash });
  let sha: string;
  let commit: SavedCommit | undefined;
  try {
    const response = await putFile(owner, repo, working.path, token, null, sentText);
    sha = response.content.sha;
    if (response.commit?.sha && response.commit.parents?.[0]?.sha) {
      commit = { sha: response.commit.sha, parentSha: response.commit.parents[0].sha };
    }
  } catch (error) {
    if (error instanceof GitHubError && ['unauthorized', 'forbidden', 'not-found', 'hourly-limit', 'short-limit', 'server'].includes(error.kind)) {
      return { type: 'failed', error };
    }
    try {
      const current = await getFile(owner, repo, working.path, token);
      if (current.text !== sentText) return error instanceof GitHubError ? { type: 'name-taken' } : { type: 'failed', error };
      sha = current.sha;
    } catch (readError) {
      // No file there means the save never arrived, so its own error says what happened.
      return { type: 'failed', error: readError instanceof GitHubError && readError.kind === 'not-found' ? error : readError };
    }
  }
  addFile(working.path, sha, commit);
  const currentDraft = readDraft(working.repo, working.path);
  if (currentDraft?.text === editorText) removeDraft(working.repo, working.path);
  else if (currentDraft) updateDraft(working.repo, working.path, { baseText: sentText, baseSha: sha, sha, lastSentHash: undefined });
  return { type: 'saved' };
}
