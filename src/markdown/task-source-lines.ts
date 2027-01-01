import type MarkdownIt from 'markdown-it';

export function taskSourceLines(md: MarkdownIt): void {
  md.core.ruler.push('task_source_lines', state => {
    const lines: Array<number | undefined> = [];
    const env = state.env;
    const offset = env && typeof env === 'object' && 'sourceLineOffset' in env && typeof env.sourceLineOffset === 'number' ? env.sourceLineOffset : 0;
    for (const token of state.tokens) {
      if (token.type === 'list_item_open') lines.push(token.map ? token.map[0] + 1 + offset : undefined);
      if (token.type === 'inline' && lines.at(-1) !== undefined && token.children) {
        for (const child of token.children) {
          if (child.type !== 'html_inline' || !child.content.startsWith('<input class="task-list-item-checkbox"')) continue;
          child.content = child.content.replace('<input ', `<input data-source-line="${lines.at(-1)}" `);
        }
      }
      if (token.type === 'list_item_close') lines.pop();
    }
  });
}
