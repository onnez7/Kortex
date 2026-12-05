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

function sanitizeInlineStyleValue(rawStyle: string, isIoSvg: boolean): string {
  if (!rawStyle) return '';
  const safeDecls: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (
      /(?:url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding)/i.test(decl)
    ) {
      continue;
    }
    if (prop === 'position') {
      const lowerVal = val.toLowerCase();
      if (lowerVal === 'fixed' || lowerVal === 'sticky') continue;
      if (lowerVal === 'absolute' && !isIoSvg) continue;
    }
    if (prop === 'z-index') continue;
    if ((prop === 'inset' || prop === 'top' || prop === 'left' || prop === 'right' || prop === 'bottom') && !isIoSvg) {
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
    if ('target' in node && node.getAttribute('target') === '_blank') {
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if ('getAttribute' in node && typeof node.getAttribute === 'function') {
      const rawStyle = node.getAttribute('style');
      if (rawStyle !== null) {
        const cls = node.getAttribute('class') || '';
        const isIoSvg = /\b(?:kortex|omusubi)-io-svg\b/.test(cls);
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
    USE_PROFILES: { html: true, svg: true },
    ALLOWED_TAGS: CARD_ALLOWED_TAGS,
    ALLOWED_ATTR: CARD_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'meta', 'link', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onanimationstart'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?:|mailto:|blob:|data:image\/(?:png|jpe?g|gif|webp|avif)|data:audio\/)|\/(?!\/)|\.)/i,
  });
}

/**
 * Sanitizes untrusted card or note CSS before assigning to `<style>.textContent`.
 * Prevents `</style>` breakout, `@import` data exfiltration, legacy expression/behavior vectors,
 * and external `url(https://...)` tracking requests.
 */
export function sanitizeCardCss(rawCss: string): string {
  if (!rawCss) return '';
  return rawCss
    .replace(/<\/?style\b[^>]*>/gi, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/behavior\s*:[^;]*;?/gi, '')
    .replace(/-moz-binding\s*:[^;]*;?/gi, '')
    .replace(/url\s*\(\s*['"]?\s*(?:https?:|\/\/|javascript:)[^)]*\)/gi, 'none');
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
