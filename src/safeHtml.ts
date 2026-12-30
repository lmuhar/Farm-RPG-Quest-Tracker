// Quest descriptions come from game data as HTML. This keeps only simple
// formatting tags, rebuilt without any attributes, and turns everything else
// into plain text, so a description can be shown with dangerouslySetInnerHTML.

const ALLOWED_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'br', 'hr', 'p', 'div', 'span',
  'center', 'font', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th',
]);

const VOID_TAGS = new Set(['br', 'hr']);

// Elements whose content is code or markup rather than text: dropped whole.
const DROP_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'textarea', 'title', 'svg', 'math']);

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^<>]*>/g;

function escapeText(text: string): string {
  return text.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#[0-9]+|#x[0-9a-fA-F]+);)/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function sanitizeDescriptionHtml(html: string): string {
  let out = '';
  let last = 0;
  let dropping: string | null = null;
  for (const m of html.matchAll(TAG)) {
    const [whole, slash, rawName] = m;
    const name = rawName.toLowerCase();
    const index = m.index;
    if (dropping) {
      if (slash && name === dropping) {
        dropping = null;
        last = index + whole.length;
      }
      continue;
    }
    out += escapeText(html.slice(last, index));
    last = index + whole.length;
    if (DROP_CONTENT.has(name)) {
      if (!slash) dropping = name;
    } else if (ALLOWED_TAGS.has(name)) {
      if (!slash) out += `<${name}>`;
      else if (!VOID_TAGS.has(name)) out += `</${name}>`;
    }
  }
  if (!dropping) out += escapeText(html.slice(last));
  return out;
}

// sanitizeDescriptionHtml over every value of an id → description map
export function sanitizeDescriptions(map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([id, html]) => [id, sanitizeDescriptionHtml(html)]));
}
