export interface Line {
  text: string;
  ending: string;
}

/** Splits at every kind of line ending. A final ending does not add an empty last line. */
export function splitLines(value: string): Line[] {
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
