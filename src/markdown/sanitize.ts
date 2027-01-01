import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'a', 'aside', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'input', 'li', 'mark', 'ol', 'p', 'pre', 's',
  'strong', 'summary', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul', 'span',
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'defs', 'clippath',
  'img', 'math', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace', 'msup', 'msub', 'msubsup', 'mfrac',
  'msqrt', 'mroot', 'mstyle', 'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'menclose',
  'mpadded', 'mphantom', 'semantics', 'annotation',
];

const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'loading', 'decoding', 'referrerpolicy', 'data-attachment-path', 'data-embed-path', 'data-embed-heading', 'data-embed-title', 'data-embed-chain', 'data-embed-depth', 'data-embedded', 'target', 'rel', 'type', 'checked', 'disabled', 'class', 'id', 'open', 'data-source-line',
  'xmlns', 'viewBox', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width',
  'height', 'fill', 'fill-opacity', 'opacity', 'text-decoration', 'stroke-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap',
  'stroke-linejoin', 'points', 'transform', 'clip-path', 'role', 'aria-label', 'aria-roledescription',
  'focusable', 'preserveAspectRatio', 'encoding', 'text-anchor', 'font-family', 'font-size', 'font-style',
  'font-weight', 'data-id', 'data-icon', 'xml:space',
  'display', 'displaystyle', 'mathvariant', 'mathcolor', 'mathbackground', 'columnalign', 'rowalign',
  'columnspacing', 'rowspacing', 'columnlines', 'rowlines', 'fence', 'form', 'stretchy', 'movablelimits',
  'notation', 'scriptlevel', 'mathsize', 'accent', 'accentunder', 'lspace', 'rspace', 'bevelled',
  'linethickness', 'largeop', 'symmetric', 'voffset',
];

DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  if (node.namespaceURI !== 'http://www.w3.org/2000/svg') return;
  if (data.attrName === 'href' && !/^#[A-Za-z0-9_.:-]+$/.test(data.attrValue)) data.keepAttr = false;
  if (['clip-path', 'fill', 'stroke'].includes(data.attrName) && /url[ ]*[(][ ]*["']?[^#)]/i.test(data.attrValue)) {
    data.keepAttr = false;
  }
});

export function sanitizeMarkdown(rendered: string): string {
  return DOMPurify.sanitize(rendered, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'foreignobject'],
    FORBID_ATTR: ['style', 'xlink:href'],
  }).replace(/<input type="checkbox"/g, '<input type="checkbox" disabled');
}
