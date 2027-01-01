export interface NoteDraft {
  repo: string;
  path: string;
  text: string;
  baseText: string;
  baseSha: string | null;
  sha: string;
  lastSentHash?: string;
  conflict?: { currentText: string; currentSha: string; draftText: string; choices: Array<'yours' | 'theirs' | 'both' | 'edit' | null>; };
}

const memoryDrafts = new Map<string, NoteDraft>();

export function draftStorageKey(repo: string, path: string): string {
  return `remote-markdown-draft:${encodeURIComponent(repo)}:${encodeURIComponent(path)}`;
}

function readStored(repo: string, path: string): Omit<NoteDraft, 'baseText' | 'baseSha'> | null {
  try {
    const value = localStorage.getItem(draftStorageKey(repo, path));
    if (!value) return null;
    const draft = JSON.parse(value) as Omit<NoteDraft, 'baseText' | 'baseSha'>;
    return draft.repo === repo && draft.path === path && typeof draft.text === 'string' && typeof draft.sha === 'string'
      ? draft
      : null;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key?.startsWith('remote-markdown-draft:')) memoryDrafts.delete(event.key.replace(/:base$/, ''));
  });
}

export function readDraft(repo: string, path: string): NoteDraft | null {
  const memory = memoryDrafts.get(draftStorageKey(repo, path));
  if (memory) return memory;
  const stored = readStored(repo, path);
  if (!stored) return null;
  try {
    const value = localStorage.getItem(`${draftStorageKey(repo, path)}:base`);
    if (value === null) return { ...stored, baseText: '', baseSha: null };
    const base = JSON.parse(value) as { sha?: unknown; text?: unknown };
    if (typeof base.text !== 'string' || typeof base.sha !== 'string') {
      return { ...stored, baseText: '', baseSha: null };
    }
    return { ...stored, baseText: base.text, baseSha: base.sha };
  } catch {
    return { ...stored, baseText: '', baseSha: null };
  }
}

export function writeDraft(draft: NoteDraft): boolean {
  const draftKey = draftStorageKey(draft.repo, draft.path);
  memoryDrafts.set(draftKey, draft);
  try {
    const previous = readStored(draft.repo, draft.path);
    if ((!previous || previous.sha !== draft.sha) && draft.baseSha === draft.sha) {
      localStorage.setItem(`${draftKey}:base`, JSON.stringify({ sha: draft.sha, text: draft.baseText }));
    }
    const { baseText: _baseText, baseSha: _baseSha, ...stored } = draft;
    localStorage.setItem(draftKey, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

export function updateDraft(repo: string, path: string, changes: Partial<Pick<NoteDraft, 'baseText' | 'baseSha' | 'sha' | 'lastSentHash'>>): NoteDraft | null {
  const latest = readDraft(repo, path);
  if (!latest) return null;
  const updated = { ...latest, ...changes };
  writeDraft(updated);
  return updated;
}

export function removeDraft(repo: string, path: string): boolean {
  const draftKey = draftStorageKey(repo, path);
  memoryDrafts.delete(draftKey);
  try {
    localStorage.removeItem(draftKey);
    localStorage.removeItem(`${draftKey}:base`);
    return true;
  } catch {
    return false;
  }
}
export function listDrafts(): Array<{ repo: string; path: string }> {
  const drafts = new Map<string, { repo: string; path: string }>();
  for (const draft of memoryDrafts.values()) drafts.set(draftStorageKey(draft.repo, draft.path), { repo: draft.repo, path: draft.path });
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const storageKey = localStorage.key(index);
      if (!storageKey?.startsWith('remote-markdown-draft:') || storageKey.endsWith(':base')) continue;
      const value = localStorage.getItem(storageKey);
      if (!value) continue;
      const draft = JSON.parse(value) as Partial<NoteDraft>;
      if (typeof draft.repo === 'string' && typeof draft.path === 'string' && typeof draft.text === 'string') {
        drafts.set(storageKey, { repo: draft.repo, path: draft.path });
      }
    }
  } catch {
    // In-memory drafts are still included when browser storage is unavailable.
  }
  return [...drafts.values()];
}

export function removeAllDrafts(): void {
  for (const { repo, path } of listDrafts()) removeDraft(repo, path);
}

export async function hashText(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

interface Line {
  text: string;
  ending: string;
}

function splitLines(value: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character !== '\r' && character !== '\n') continue;
    const size = character === '\r' && value[index + 1] === '\n' ? 2 : 1;
    lines.push({ text: value.slice(start, index), ending: value.slice(index, index + size) });
    index += size - 1;
    start = index + 1;
  }
  if (start < value.length || !lines.length) lines.push({ text: value.slice(start), ending: '' });
  return lines;
}

function fallbackEnding(lines: Line[]): string {
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (line.ending) counts.set(line.ending, (counts.get(line.ending) ?? 0) + 1);
  }
  return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? '\n';
}

function preserveCommonEndings(edited: Line[], ending: string): string {
  return edited.map(line => line.text + (line.ending ? ending : '')).join('');
}

export function restoreLineEndings(baseText: string, editedText: string): string {
  const bom = baseText.startsWith('\uFEFF') ? '\uFEFF' : '';
  const base = splitLines(bom ? baseText.slice(1) : baseText);
  const edited = splitLines(editedText);
  if (editedText === (bom ? baseText.slice(1) : baseText)) return baseText;
  if (editedText.includes('\r')) return bom + editedText;
  const endings = new Set(base.map(line => line.ending).filter(Boolean));
  if (endings.size <= 1) return bom + preserveCommonEndings(edited, [...endings][0] ?? '\n');

  let prefix = 0;
  while (prefix < base.length && prefix < edited.length && base[prefix].text === edited[prefix].text) prefix++;
  let suffix = 0;
  while (suffix < base.length - prefix && suffix < edited.length - prefix && base[base.length - 1 - suffix].text === edited[edited.length - 1 - suffix].text) suffix++;

  const baseEnd = base.length - suffix;
  const editedEnd = edited.length - suffix;
  const leftCount = baseEnd - prefix;
  const rightCount = editedEnd - prefix;
  const mapped = new Map<number, string>();
  const work = leftCount * rightCount;
  if (work <= 250_000) {
    const columns = rightCount + 1;
    const lcs = new Uint32Array((leftCount + 1) * columns);
    for (let left = leftCount - 1; left >= 0; left--) {
      for (let right = rightCount - 1; right >= 0; right--) {
        const index = left * columns + right;
        lcs[index] = base[prefix + left].text === edited[prefix + right].text
          ? lcs[(left + 1) * columns + right + 1] + 1
          : Math.max(lcs[(left + 1) * columns + right], lcs[left * columns + right + 1]);
      }
    }
    let left = 0;
    let right = 0;
    while (left < leftCount && right < rightCount) {
      if (base[prefix + left].text === edited[prefix + right].text) {
        mapped.set(prefix + right++, base[prefix + left++].ending);
      } else if (lcs[(left + 1) * columns + right] >= lcs[left * columns + right + 1]) left++;
      else right++;
    }
  } else {
    const positions = new Map<string, number[]>();
    for (let index = prefix; index < baseEnd; index++) {
      const line = base[index];
      const candidates = positions.get(line.text) ?? [];
      candidates.push(index);
      positions.set(line.text, candidates);
    }
    const cursors = new Map<string, number>();
    let lastBase = prefix - 1;
    for (let index = prefix; index < editedEnd; index++) {
      const line = edited[index];
      const candidates = positions.get(line.text);
      const cursor = cursors.get(line.text) ?? 0;
      const baseIndex = candidates?.[cursor];
      if (baseIndex !== undefined && baseIndex > lastBase) {
        mapped.set(index, base[baseIndex].ending);
        cursors.set(line.text, cursor + 1);
        lastBase = baseIndex;
      }
    }
  }

  const fallback = fallbackEnding(base);
  let previousEnding = '';
  return bom + edited.map((line, index) => {
    let ending: string;
    if (!line.ending) ending = '';
    else if (index < prefix) ending = base[index].ending || line.ending || fallback;
    else if (index >= editedEnd) ending = base[baseEnd + index - editedEnd].ending || line.ending || fallback;
    else ending = mapped.get(index) || (leftCount === rightCount ? base[index].ending : '') || fallback;
    // A lone CR, then an empty line ending in LF, would read back as one CRLF and lose the empty line.
    if (previousEnding === '\r' && !line.text && ending === '\n') ending = '\r';
    previousEnding = ending;
    return line.text + ending;
  }).join('');
}
