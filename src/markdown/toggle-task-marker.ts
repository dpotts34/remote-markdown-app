export function toggleTaskMarker(text: string, sourceLine: number, checked: boolean): string | null {
  const start = text.startsWith('\uFEFF') ? 1 : 0;
  let lineStart = start;
  for (let line = 1; line < sourceLine; line += 1) {
    const newline = /[\r\n]/g;
    newline.lastIndex = lineStart;
    const match = newline.exec(text);
    if (!match) return null;
    lineStart = match.index + (text[match.index] === '\r' && text[match.index + 1] === '\n' ? 2 : 1);
  }
  const newline = /[\r\n]/g;
  newline.lastIndex = lineStart;
  const match = newline.exec(text);
  const lineEnd = match ? match.index : text.length;
  const line = text.slice(lineStart, lineEnd);
  const task = /^(?:[ \t]*>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\]/.exec(line);
  if (!task) return null;
  const markerIndex = lineStart + task[0].lastIndexOf('[') + 1;
  const marker = text[markerIndex];
  if (marker !== ' ' && marker !== 'x' && marker !== 'X') return null;
  const next = checked ? 'x' : ' ';
  return marker === next ? text : text.slice(0, markerIndex) + next + text.slice(markerIndex + 1);
}
