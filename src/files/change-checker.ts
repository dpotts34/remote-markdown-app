import { getBranchHead } from '../github/api';

export interface ChangeCheck {
  commitSha: string;
  etag: string | null;
}

export async function checkForChanges(repo: string, branch: string, token: string, known: ChangeCheck): Promise<ChangeCheck | null> {
  const [owner, name] = repo.split('/');
  const latest = await getBranchHead(owner, name, branch, token, known.etag ?? undefined);
  if (latest.unchanged) return known;
  return { commitSha: latest.sha, etag: latest.etag };
}
