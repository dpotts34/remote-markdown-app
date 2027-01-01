export interface ConflictPart {
  start: number;
  end: number;
  yours: string;
  theirs: string;
  yoursContext: string;
  theirsContext: string;
}

export interface MergeResult {
  text: string;
  conflicts: ConflictPart[];
}

interface Line { text: string; ending: string }
interface Change { start: number; end: number; lines: Line[]; before?: Line; sideStart: number; sideEnd: number }
type DiffStep = { type: 'equal' | 'insert' | 'delete'; baseIndex: number; sideIndex: number };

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

function textOf(items: Line[]): string {
  return items.map(item => item.text + item.ending).join('');
}

function sameLines(a: Line[], b: Line[]): boolean {
  return a.length === b.length && a.every((line, index) => line.text === b[index].text);
}

function changes(base: Line[], side: Line[]): Change[] {
  let prefix = 0;
  while (prefix < base.length && prefix < side.length && base[prefix].text === side[prefix].text) prefix++;
  let suffix = 0;
  while (suffix < base.length - prefix && suffix < side.length - prefix && base[base.length - 1 - suffix].text === side[side.length - 1 - suffix].text) suffix++;
  const baseEnd = base.length - suffix;
  const sideEnd = side.length - suffix;
  const n = baseEnd - prefix, m = sideEnd - prefix;
  if (!n && !m) return [];

  const trace: Int32Array[] = [];
  let previous = new Int32Array(0);
  let distance = -1;
  for (let d = 0; d <= Math.min(n + m, 512); d++) {
    const current = new Int32Array(2 * d + 1);
    const at = (k: number) => k < -(d - 1) || k > d - 1 ? Number.NEGATIVE_INFINITY : previous[k + d - 1];
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (d === 0) x = 0;
      else if (k === -d || (k !== d && at(k - 1) < at(k + 1))) x = at(k + 1);
      else x = at(k - 1) + 1;
      let y = x - k;
      while (x < n && y < m && base[prefix + x].text === side[prefix + y].text) { x++; y++; }
      current[k + d] = x;
      if (x >= n && y >= m) { distance = d; break; }
    }
    trace.push(current);
    if (distance >= 0) break;
    previous = current;
  }

  if (distance < 0) {
    return [{ start: prefix, end: baseEnd, lines: side.slice(prefix, sideEnd), before: prefix ? side[prefix - 1] : undefined, sideStart: prefix, sideEnd }];
  }

  const reversed: DiffStep[] = [];
  let x = n, y = m;
  for (let d = distance; d > 0; d--) {
    const previousFrontier = trace[d - 1];
    const at = (k: number) => k < -(d - 1) || k > d - 1 ? Number.NEGATIVE_INFINITY : previousFrontier[k + d - 1];
    const k = x - y;
    const previousK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const previousX = at(previousK);
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY) {
      reversed.push({ type: 'equal', baseIndex: prefix + x - 1, sideIndex: prefix + y - 1 });
      x--; y--;
    }
    if (x === previousX) {
      reversed.push({ type: 'insert', baseIndex: prefix + x, sideIndex: prefix + y - 1 });
      y--;
    } else {
      reversed.push({ type: 'delete', baseIndex: prefix + x - 1, sideIndex: prefix + y });
      x--;
    }
  }
  while (x > 0 && y > 0) {
    reversed.push({ type: 'equal', baseIndex: prefix + x - 1, sideIndex: prefix + y - 1 });
    x--; y--;
  }
  while (x > 0) { reversed.push({ type: 'delete', baseIndex: prefix + --x, sideIndex: prefix + y }); }
  while (y > 0) { reversed.push({ type: 'insert', baseIndex: prefix + x, sideIndex: prefix + --y }); }

  const steps = reversed.reverse();
  const result: Change[] = [];
  let baseIndex = prefix, sideIndex = prefix;
  let start: number | null = null, sideStart = prefix;
  let inserted: Line[] = [];
  const flush = () => {
    if (start === null) return;
    result.push({ start, end: baseIndex, lines: inserted, before: sideStart ? side[sideStart - 1] : undefined, sideStart, sideEnd: sideIndex });
    start = null;
    inserted = [];
  };
  for (const step of steps) {
    if (step.type === 'equal') {
      flush(); baseIndex++; sideIndex++;
    } else {
      if (start === null) { start = baseIndex; sideStart = sideIndex; }
      if (step.type === 'delete') baseIndex++;
      else inserted.push(side[sideIndex++]);
    }
  }
  flush();
  return result;
}

function apply(base: Line[], start: number, end: number, edits: Change[]): Line[] {
  const out: Line[] = [];
  let cursor = start;
  for (const edit of edits) {
    out.push(...base.slice(cursor, edit.start));
    if (edit.start === edit.end && edit.before && out.length) out[out.length - 1] = { ...out[out.length - 1], ending: edit.before.ending };
    out.push(...edit.lines);
    cursor = edit.end;
  }
  out.push(...base.slice(cursor, end));
  return out;
}

function context(side: Line[], start: number, end: number): string {
  return textOf(side.slice(Math.max(0, start - 2), Math.min(side.length, end + 2)));
}

export function combineLines(baseText: string, yoursText: string, theirsText: string): MergeResult {
  const bom = String.fromCharCode(0xfeff);
  const cleanBase = baseText.startsWith(bom) ? baseText.slice(1) : baseText;
  const cleanYours = yoursText.startsWith(bom) ? yoursText.slice(1) : yoursText;
  const cleanTheirs = theirsText.startsWith(bom) ? theirsText.slice(1) : theirsText;
  if (cleanBase === cleanYours) return { text: cleanTheirs, conflicts: [] };
  if (cleanBase === cleanTheirs || cleanYours === cleanTheirs) return { text: cleanYours, conflicts: [] };
  const base = lines(cleanBase);
  const yourLines = lines(cleanYours);
  const theirLines = lines(cleanTheirs);

  const yours = changes(base, yourLines), theirs = changes(base, theirLines);
  const result: Line[] = [];
  const conflicts: ConflictPart[] = [];
  let cursor = 0, yi = 0, ti = 0;
  while (yi < yours.length || ti < theirs.length) {
    const nextY = yours[yi], nextT = theirs[ti];
    const next = !nextT || (nextY && nextY.start <= nextT.start) ? nextY : nextT;
    if (!next) break;
    if (next.start > cursor) result.push(...base.slice(cursor, next.start));
    const start = next.start;
    let end = next.end;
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
    const insertion = [...yGroup, ...tGroup].find(edit => edit.start === edit.end && edit.before);
    if (insertion?.before && result.length) result[result.length - 1] = { ...result[result.length - 1], ending: insertion.before.ending };
    const yLines = apply(base, start, end, yGroup), tLines = apply(base, start, end, tGroup);
    if (!yGroup.length) result.push(...tLines);
    else if (!tGroup.length) result.push(...yLines);
    else if (sameLines(yLines, tLines)) result.push(...yLines);
    else {
      const yoursPart = textOf(yLines), theirsPart = textOf(tLines);
      const at = result.length;
      result.push(...yLines);
      conflicts.push({ start: at, end: at + yLines.length, yours: yoursPart, theirs: theirsPart,
        yoursContext: context(yourLines, yGroup[0].sideStart, yGroup[yGroup.length - 1].sideEnd),
        theirsContext: context(theirLines, tGroup[0].sideStart, tGroup[tGroup.length - 1].sideEnd) });
    }
    cursor = end;
  }
  result.push(...base.slice(cursor));
  const final = result.at(-1);
  if (final) {
    for (const [side, edits] of [[yourLines, yours], [theirLines, theirs]] as const) {
      const trailingChange = edits.at(-1);
      if (trailingChange && trailingChange.end === base.length && trailingChange.start < trailingChange.end && side.at(-1)?.text === final.text) {
        final.ending = side.at(-1)!.ending;
      }
    }
  }
  for (let i = 0; i < result.length - 1; i++) {
    if (!result[i].ending) result[i] = { ...result[i], ending: theirLines[0].ending || '\n' };
  }
  return { text: textOf(result), conflicts };
}
