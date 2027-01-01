import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import DOMPurify from 'dompurify';

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: false }).use(taskLists, { enabled: false });
markdown.disable('image');
markdown.validateLink = value => {
  try {
    const link = new URL(value, location.href);
    return ['http:', 'https:', 'mailto:'].includes(link.protocol) && /^(https?:\/\/|mailto:)/i.test(value);
  } catch {
    return false;
  }
};
markdown.renderer.rules.link_open = (tokens, index, options, _environment, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};

export function renderMarkdown(source: string): string {
  const rendered = markdown.render(source);
  return DOMPurify.sanitize(rendered, {
    ALLOWED_TAGS: ['a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'input', 'li', 'ol', 'p', 'pre', 's', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'type', 'checked', 'disabled'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['style'],
  }).replace(/<input type="checkbox"/g, '<input type="checkbox" disabled');
}
