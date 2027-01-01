export interface ConflictPart {
  start: number;
  end: number;
  yours: string;
  theirs: string;
}

export interface MergeResult {
  text: string;
  conflicts: ConflictPart[];
}

interface Line { text: string; ending: string }
interface Change { start: number; end: number; lines: Line[] }

function lines(text: string): Line[] {
  const result: Line[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\r' && text[i] !== '\n') continue;
    const size = text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    result.push({ text: text.slice(start, i), ending: text.slice(i, i + size) });
    i += size - 1;
    start = i + 1;
  }
  if (start < text.length || result.length === 0) result.push({ text: text.slice(start), ending: '' });
  return result;
}

function changes(base: Line[], side: Line[]): Change[] {
  const n = base.length, m = side.length;
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    lcs[i * width + j] = base[i].text === side[j].text
      ? lcs[(i + 1) * width + j + 1] + 1
      : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
  }
  const edits: Change[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && base[i].text === side[j].text) { i++; j++; continue; }
    const start = i;
    const inserted: Line[] = [];
    while (i < n || j < m) {
      if (i < n && j < m && base[i].text === side[j].text) break;
      if (j < m && (i === n || lcs[i * width + j + 1] > lcs[(i + 1) * width + j])) inserted.push(side[j++]);
      else if (i < n) i++;
      else inserted.push(side[j++]);
    }
    edits.push({ start, end: i, lines: inserted });
  }
  return edits;
}

function sameLines(a: Line[], b: Line[]): boolean {
  return a.length === b.length && a.every((line, index) => line.text === b[index].text);
}

function apply(base: Line[], start: number, end: number, edits: Change[]): Line[] {
  const out: Line[] = [];
  let cursor = start;
  for (const edit of edits) {
    out.push(...base.slice(cursor, edit.start), ...edit.lines);
    cursor = edit.end;
  }
  out.push(...base.slice(cursor, end));
  return out;
}

export function combineLines(baseText: string, yoursText: string, theirsText: string): MergeResult {
  const baseLines = lines(baseText), yourLines = lines(yoursText), theirLines = lines(theirsText);
  if (sameLines(baseLines, yourLines)) return { text: theirsText, conflicts: [] };
  if (sameLines(baseLines, theirLines) || sameLines(yourLines, theirLines)) return { text: yoursText, conflicts: [] };
  const base = baseLines, yours = changes(base, yourLines), theirs = changes(base, theirLines);
  const result: Line[] = [];
  const conflicts: ConflictPart[] = [];
  let cursor = 0, yi = 0, ti = 0;
  while (yi < yours.length || ti < theirs.length) {
    const nextY = yours[yi], nextT = theirs[ti];
    const next = !nextT || (nextY && nextY.start <= nextT.start) ? nextY : nextT;
    if (!next) break;
    if (next.start > cursor) result.push(...base.slice(cursor, next.start));
    let start = next.start, end = next.end;
    const yGroup: Change[] = [], tGroup: Change[] = [];
    let expanded = true;
    while (expanded) {
      expanded = false;
      while (yi < yours.length && yours[yi].start <= end) {
        const item = yours[yi++]; yGroup.push(item); end = Math.max(end, item.end); expanded = true;
      }
      while (ti < theirs.length && theirs[ti].start <= end) {
        const item = theirs[ti++]; tGroup.push(item); end = Math.max(end, item.end); expanded = true;
      }
    }
    const yLines = apply(base, start, end, yGroup), tLines = apply(base, start, end, tGroup);
    if (!yGroup.length) result.push(...tLines);
    else if (!tGroup.length) result.push(...yLines);
    else if (sameLines(yLines, tLines)) result.push(...yLines);
    else {
      const yours = yLines.map(line => line.text + line.ending).join('');
      const theirs = tLines.map(line => line.text + line.ending).join('');
      const at = result.length;
      result.push(...yLines);
      conflicts.push({ start: at, end: at + yLines.length, yours, theirs });
    }
    cursor = end;
  }
  result.push(...base.slice(cursor));
  return { text: result.map(line => line.text + line.ending).join(''), conflicts };
}
