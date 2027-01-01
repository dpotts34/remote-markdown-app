import type { Token } from 'markdown-it';


export function allTokens(tokens: Token[]): Token[] {
  const result: Token[] = [];
  for (const token of tokens) {
    result.push(token);
    if (token.children) result.push(...allTokens(token.children));
  }
  return result;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

export function stripBlockContainers(line: string): string {
  let remaining = line;
  while (true) {
    const quote = /^ {0,3}> ?/.exec(remaining);
    if (quote) {
      remaining = remaining.slice(quote[0].length);
      continue;
    }
    const list = /^ {0,3}(?:[-+*]|[0-9]+[.)])[ \t]+/.exec(remaining);
    if (list) {
      remaining = remaining.slice(list[0].length);
      continue;
    }
    return remaining;
  }
}
