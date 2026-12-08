import DOMPurify from 'dompurify';

const CARD_ALLOWED_TAGS = [
  'a',
  'abbr',
  'audio',
  'b',
  'blockquote',
  'br',
  'button',
  'caption',
  'circle',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'dfn',
  'div',
  'dl',
  'dt',
  'ellipse',
  'em',
  'figcaption',
  'figure',
  'font',
  'g',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'kbd',
  'li',
  'line',
  'mark',
  'ol',
  'p',
  'path',
  'polygon',
  'polyline',
  'pre',
  'q',
  'rect',
  'rp',
  'rt',
  'ruby',
  's',
  'samp',
  'section',
  'small',
  'source',
  'span',
  'strike',
  'strong',
  'sub',
  'summary',
  'sup',
  'svg',
  'table',
  'tbody',
  'td',
  'text',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
  'var',
  'video',
  'wbr',
];

const CARD_ALLOWED_ATTR = [
  'alt',
  'aria-hidden',
  'aria-label',
  'class',
  'colspan',
  'controls',
  'cx',
  'cy',
  'd',
  'data-audio-src',
  'data-cloze',
  'data-tts-lang',
  'data-tts-text',
  'dir',
  'fill',
  'font-size',
  'font-weight',
  'height',
  'href',
  'id',
  'lang',
  'open',
  'points',
  'preserveaspectratio',
  'r',
  'rel',
  'rowspan',
  'rx',
  'ry',
  'src',
  'stroke',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-width',
  'style',
  'target',
  'text-anchor',
  'title',
  'type',
  'viewbox',
  'width',
  'x',
  'x1',
  'x2',
  'y',
  'y1',
  'y2',
];

function stripCssCommentsFixpoint(input: string): string {
  let out = input;
  for (let i = 0; i < 8; i++) {
    const next = out.replace(/\/\*[\s\S]*?\*\//g, '');
    if (next === out) break;
    out = next;
  }
  return out;
}

const LOGICAL_OFFSET_PROPS = new Set([
  'inset',
  'inset-block',
  'inset-block-start',
  'inset-block-end',
  'inset-inline',
  'inset-inline-start',
  'inset-inline-end',
  'top',
  'left',
  'right',
  'bottom',
]);

function sanitizeInlineStyleValue(rawStyle: string, isIoSvg: boolean): string {
  if (!rawStyle) return '';
  const safeDecls: string[] = [];
  const decommented = stripCssCommentsFixpoint(rawStyle);
  for (const decl of decommented.split(';')) {
    if (decl.includes('/*') || decl.includes('*/')) continue;
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (
      /\\/.test(decl) ||
      /(?:url\s*\(|src\s*\(|image-set\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding)/i.test(decl)
    ) {
      continue;
    }
    if (prop === 'position') {
      const normalizedPos = val.replace(/\s*!important\s*$/i, '').trim().toLowerCase();
      if (/^(?:fixed|sticky)\b/.test(normalizedPos)) continue;
      if (/^absolute\b/.test(normalizedPos) && !isIoSvg) continue;
    }
    if (prop === 'z-index') continue;
    if (LOGICAL_OFFSET_PROPS.has(prop) && !isIoSvg) {
      continue;
    }
    safeDecls.push(`${prop}: ${val}`);
  }
  return safeDecls.join('; ');
}

let hookInstalled = false;
function ensureDomPurifyHooks(): void {
  if (hookInstalled || typeof window === 'undefined') return;
  hookInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if ('target' in node && (node.getAttribute('target') || '').toLowerCase() === '_blank') {
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if ('getAttribute' in node && typeof node.getAttribute === 'function') {
      const rawStyle = node.getAttribute('style');
      if (rawStyle !== null) {
        const cls = node.getAttribute('class') || '';
        const tag = (node.tagName || '').toLowerCase();
        const isIoSvg = tag === 'svg' && /\b(?:kortex|omusubi)-io-svg\b/.test(cls);
        const cleaned = sanitizeInlineStyleValue(rawStyle, isIoSvg);
        if (cleaned) {
          node.setAttribute('style', cleaned);
        } else {
          node.removeAttribute('style');
        }
      }
    }
  });
}

/**
 * Sanitizes flashcard HTML (including imported .apkg and shared decks) using DOMPurify.
 * Strips <script>, <iframe>, <object>, inline on* handlers, and javascript: URIs
 * while preserving safe rich-text, audio buttons, Cloze spans, and Image Occlusion SVG masks.
 */
export function sanitizeCardHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  ensureDomPurifyHooks();
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: CARD_ALLOWED_TAGS,
    ALLOWED_ATTR: CARD_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'meta', 'link', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onanimationstart'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?:|mailto:|blob:|data:image\/(?:png|jpe?g|gif|webp|avif)|data:audio\/)|\/(?!\/)|\.)/i,
  });
}

function decodeCssEscapes(input: string): string {
  return input.replace(/\\([0-9a-fA-F]{1,6})\s?|\\([^\r\n\f])/g, (_, hex: string, ch: string) => {
    if (hex) {
      const cp = Number.parseInt(hex, 16);
      if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\uFFFD';
      return String.fromCodePoint(cp);
    }
    return ch ?? '';
  });
}

function isSafeCssUrl(rawArg: string): boolean {
  const unquoted = rawArg
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  if (!unquoted) return false;
  if (unquoted.startsWith('//') || unquoted.startsWith('/\\')) return false;
  if (/^\/api\/media\//i.test(unquoted)) return true;
  if (/^data:image\/(?:png|jpe?g|gif|webp|avif);/i.test(unquoted)) return true;
  // Allow plain relative asset paths without any URI scheme (`:`) or leading `//`
  if (!unquoted.includes(':') && !unquoted.startsWith('/')) return true;
  return false;
}

/**
 * Sanitizes untrusted card or note CSS before assigning to `<style>.textContent`.
 * Uses a single fixpoint loop to prevent nested comments, escaped comments/schemes,
 * `</style>` reconstruction, `@import` / `@font-face` exfiltration, legacy vectors,
 * and non-allowlisted `url(...)` / `src(...)` references.
 */
export function sanitizeCardCss(rawCss: string): string {
  if (!rawCss) return '';
  let css = rawCss;
  for (let pass = 0; pass < 10; pass++) {
    const prev = css;
    css = stripCssCommentsFixpoint(css);
    css = decodeCssEscapes(css).replace(/\\/g, '');
    css = stripCssCommentsFixpoint(css).replace(/\/\*|\*\//g, '');
    css = css
      .replace(/<\/?style\b[^>]*>/gi, '')
      .replace(/@import\b[^;]*;?/gi, '')
      .replace(/@font-face\s*\{[^}]*\}/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/behavior\s*:[^;]*;?/gi, '')
      .replace(/-moz-binding\s*:[^;]*;?/gi, '')
      .replace(/image-set\s*\([^)]*\)/gi, 'none')
      .replace(/\bsrc\s*\([^)]*\)/gi, 'none')
      .replace(/url\s*\(([^)]*)\)/gi, (full, inner: string) =>
        isSafeCssUrl(inner) ? full : 'none'
      );
    if (css === prev) break;
  }
  return css;
}

/**
 * Safely extracts plain text from HTML without executing inline event handlers
 * (unlike `div.innerHTML = html`, `DOMParser` does not fetch images or run `onerror`).
 */
export function extractSafePlainText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
    } catch {
      // Fallback to regex strip
    }
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
