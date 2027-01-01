export function toggleTaskMarker(text: string, sourceLine: number, checked: boolean): string | null {
  const start = text.startsWith('\uFEFF') ? 1 : 0;
  let lineStart = start;
  for (let line = 1; line < sourceLine; line += 1) {
    const newline = text.indexOf('\n', lineStart);
    if (newline < 0) return null;
    lineStart = newline + 1;
  }
  const newline = text.indexOf('\n', lineStart);
  const lineEnd = newline < 0 ? text.length : newline;
  const line = text.slice(lineStart, lineEnd);
  const task = /^(?:[ \t]{0,3}>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\]/.exec(line);
  if (!task) return null;
  const markerIndex = lineStart + task[0].lastIndexOf('[') + 1;
  const marker = text[markerIndex];
  if (marker !== ' ' && marker !== 'x' && marker !== 'X') return null;
  const next = checked ? 'x' : ' ';
  return marker === next ? text : text.slice(0, markerIndex) + next + text.slice(markerIndex + 1);
}
