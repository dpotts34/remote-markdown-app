export interface NoteDraft {
  path: string;
  text: string;
  baseText: string;
  sha: string;
}

const PREFIX = 'remote-markdown-draft:';

export function readDraft(path: string): NoteDraft | null {
  try {
    const value = localStorage.getItem(PREFIX + path);
    if (!value) return null;
    const draft = JSON.parse(value) as NoteDraft;
    return draft.path === path && typeof draft.text === 'string' && typeof draft.baseText === 'string' && typeof draft.sha === 'string'
      ? draft
      : null;
  } catch {
    return null;
  }
}

export function writeDraft(draft: NoteDraft): boolean {
  try {
    localStorage.setItem(PREFIX + draft.path, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function removeDraft(path: string): boolean {
  try {
    localStorage.removeItem(PREFIX + path);
    return true;
  } catch {
    return false;
  }
}

function splitLines(value: string): Array<{ text: string; ending: string }> {
  const result: Array<{ text: string; ending: string }> = [];
  const expression = /([^\r\n]*)(\r\n|\n|$)/g;
  let match: RegExpExecArray | null;
  while ((match = expression.exec(value)) && (match[0] || expression.lastIndex < value.length)) {
      result.push({ text: match[1], ending: match[2] });
    if (!match[0]) break;
  }
  return result;
}

export function restoreLineEndings(baseText: string, editedText: string): string {
  const bom = baseText.startsWith('\uFEFF') ? '\uFEFF' : '';
  const base = splitLines(bom ? baseText.slice(1) : baseText);
  const edited = splitLines(editedText);
  const rows = base.length + 1;
  const columns = edited.length + 1;
  const lcs = new Uint32Array(rows * columns);
  for (let left = base.length - 1; left >= 0; left--) {
    for (let right = edited.length - 1; right >= 0; right--) {
      const index = left * columns + right;
      lcs[index] = base[left].text === edited[right].text
        ? lcs[(left + 1) * columns + right + 1] + 1
        : Math.max(lcs[(left + 1) * columns + right], lcs[left * columns + right + 1]);
    }
  }
  const matched = new Map<number, string>();
  let left = 0;
  let right = 0;
  while (left < base.length && right < edited.length) {
    if (base[left].text === edited[right].text) {
      matched.set(right++, base[left++].ending);
    } else if (lcs[(left + 1) * columns + right] >= lcs[left * columns + right + 1]) left++;
    else right++;
  }
  const endingCounts = new Map<string, number>();
  for (const line of base) if (line.ending) endingCounts.set(line.ending, (endingCounts.get(line.ending) ?? 0) + 1);
  const fallback = [...endingCounts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '\n';
  return bom + edited.map((line, index) => {
    const ending = line.ending ? (matched.get(index) || fallback) : '';
    return line.text + ending;
  }).join('');
}
