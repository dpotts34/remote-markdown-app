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


