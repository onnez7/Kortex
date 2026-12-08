import type { Card, CardTemplateDef, ImageOcclusionMask, Note, NoteFieldDef, Notetype } from './types.js';

export interface RenderedCardSides {
  questionHtml: string;
  answerHtml: string;
  css: string;
  audioFilesFront: string[];
  audioFilesBack: string[];
  typingExpectedAnswer: string | null;
}

const SOUND_TAG_RE = /\[sound:([^\]]+)\]/gi;
const CLOZE_TAG_RE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/gi;

export function escapeHtmlAttr(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Extracts all Cloze card ordinals (0-based: c1 -> 0, c2 -> 1, ...) from note fields.
 */
export function extractClozeOrdinals(fields: string[]): number[] {
  const ordinals = new Set<number>();
  for (const field of fields) {
    let match: RegExpExecArray | null;
    const regex = new RegExp(CLOZE_TAG_RE.source, 'gi');
    while ((match = regex.exec(field)) !== null) {
      const idx = parseInt(match[1], 10);
      if (idx >= 1 && idx <= 99) {
        ordinals.add(idx - 1);
      }
    }
  }
  return Array.from(ordinals).sort((a, b) => a - b);
}

/**
 * Extracts Image Occlusion card ordinals (`groupOrd`) from serialized masks JSON in field[1].
 */
export function extractImageOcclusionOrdinals(masksJson: string): number[] {
  try {
    const masks = JSON.parse(masksJson || '[]') as ImageOcclusionMask[];
    if (!Array.isArray(masks) || masks.length === 0) return [0];
    const set = new Set<number>();
    for (const m of masks) {
      if (typeof m.groupOrd === 'number' && m.groupOrd >= 0) {
        set.add(m.groupOrd);
      }
    }
    return set.size > 0 ? Array.from(set).sort((a, b) => a - b) : [0];
  } catch {
    return [0];
  }
}

export function stripHtmlForCheck(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(SOUND_TAG_RE, '')
    .trim();
}

/**
 * Detects duplicate notes sharing the same normalized first field within a notetype.
 */
export function findDuplicateNotes(
  firstFieldValue: string,
  notetypeId: string,
  allNotes: Note[],
  excludeNoteId?: string
): Note[] {
  const target = stripHtmlForCheck(firstFieldValue).toLowerCase();
  if (!target) return [];
  return allNotes.filter(
    (n) =>
      !n.deleted &&
      n.id !== excludeNoteId &&
      n.notetypeId === notetypeId &&
      stripHtmlForCheck(n.fields[0] || '').toLowerCase() === target
  );
}

/**
 * Finds "Empty Cards" whose rendered Front side is empty (e.g. deleted Cloze ordinal or blank conditional).
 */
export function findEmptyCardIds(
  cards: Card[],
  notes: Note[],
  notetypes: Notetype[]
): string[] {
  const noteMap = new Map(notes.map((n) => [n.id, n]));
  const ntMap = new Map(notetypes.map((nt) => [nt.id, nt]));
  const emptyIds: string[] = [];

  for (const c of cards) {
    if (c.deleted) continue;
    const note = noteMap.get(c.noteId);
    if (!note || note.deleted) {
      emptyIds.push(c.id);
      continue;
    }
    const nt = ntMap.get(note.notetypeId);
    if (!nt) continue;

    if (nt.kind === 'cloze') {
      const ords = extractClozeOrdinals(note.fields);
      if (!ords.includes(c.ord)) emptyIds.push(c.id);
    } else if (nt.kind === 'image_occlusion') {
      const ords = extractImageOcclusionOrdinals(note.fields[1] || '[]');
      if (!ords.includes(c.ord)) emptyIds.push(c.id);
    } else {
      const rendered = renderCardContent({
        notetype: nt,
        fields: note.fields,
        tags: note.tags,
        cardOrd: c.ord,
      });
      if (
        !stripHtmlForCheck(rendered.questionHtml) &&
        !/<img\b/i.test(rendered.questionHtml) &&
        rendered.audioFilesFront.length === 0
      ) {
        emptyIds.push(c.id);
      }
    }
  }
  return emptyIds;
}

/**
 * Character-by-character Anki-style typing comparison diff.
 */
export function computeTypingDiffSegments(
  typed: string,
  expected: string
): Array<{ char: string; status: 'match' | 'wrong' | 'missing' }> {
  const out: Array<{ char: string; status: 'match' | 'wrong' | 'missing' }> = [];
  const maxLen = Math.max(typed.length, expected.length);
  for (let i = 0; i < maxLen; i++) {
    const t = typed[i];
    const e = expected[i];
    if (t !== undefined && e !== undefined) {
      out.push({
        char: t,
        status: t.toLowerCase() === e.toLowerCase() ? 'match' : 'wrong',
      });
    } else if (t !== undefined) {
      out.push({ char: t, status: 'wrong' });
    } else if (e !== undefined) {
      out.push({ char: e, status: 'missing' });
    }
  }
  return out;
}

function getOwnField(fieldMap: Record<string, string>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(fieldMap, key) ? fieldMap[key] : undefined;
}

function processConditionals(template: string, fieldMap: Record<string, string>): string {
  let output = template;
  // Support nested conditionals up to depth 5
  for (let pass = 0; pass < 5; pass++) {
    const prev = output;
    output = output.replace(/\{\{#([^}]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_m, rawName, inner) => {
      const key = String(rawName).trim();
      const val = getOwnField(fieldMap, key) ?? '';
      return stripHtmlForCheck(val).length > 0 || /<img\b/i.test(val) ? inner : '';
    });
    output = output.replace(/\{\{\^([^}]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_m, rawName, inner) => {
      const key = String(rawName).trim();
      const val = getOwnField(fieldMap, key) ?? '';
      return stripHtmlForCheck(val).length === 0 && !/<img\b/i.test(val) ? inner : '';
    });
    if (output === prev) break;
  }
  return output;
}

function renderClozeField(rawField: string, targetNumber: number, isBackSide: boolean): string {
  return rawField.replace(CLOZE_TAG_RE, (_m, numStr, answer, hint) => {
    const clozeNum = parseInt(numStr, 10);
    if (clozeNum === targetNumber) {
      if (isBackSide) {
        return `<span class="cloze cloze-active">${answer}</span>`;
      }
      const prompt = hint ? `[${escapeHtmlAttr(hint)}]` : '[...]';
      return `<span class="cloze cloze-blank" data-cloze="${clozeNum}">${prompt}</span>`;
    }
    return answer;
  });
}

function renderImageOcclusionCard(
  fields: string[],
  cardOrd: number,
  mediaBaseUrl: string
): RenderedCardSides {
  const rawImg = fields[0] || '';
  const masksJson = fields[1] || '[]';
  const header = fields[2] || '';
  const backExtra = fields[3] || '';
  const mode = (fields[4] || 'hide-all-guess-one').trim();

  let masks: ImageOcclusionMask[] = [];
  try {
    const parsed = JSON.parse(masksJson);
    masks = Array.isArray(parsed) ? (parsed as ImageOcclusionMask[]) : [];
  } catch {
    masks = [];
  }

  const safeNum = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
  };

  const buildSvgOverlay = (isBack: boolean): string => {
    const shapes = masks
      .map((m) => {
        const x = safeNum(m.x);
        const y = safeNum(m.y);
        const w = safeNum(m.width);
        const h = safeNum(m.height);
        const isTarget = m.groupOrd === cardOrd;
        if (!isTarget && mode === 'hide-one-guess-one') {
          return '';
        }
        if (isBack && isTarget) {
          return m.shape === 'ellipse'
            ? `<ellipse class="io-mask io-mask-revealed" cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" />`
            : `<rect class="io-mask io-mask-revealed" x="${x}" y="${y}" width="${w}" height="${h}" rx="1.2" />`;
        }
        const cls = isTarget ? 'io-mask io-mask-target' : 'io-mask io-mask-other';
        const shapeTag =
          m.shape === 'ellipse'
            ? `<ellipse class="${cls}" cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" />`
            : `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="1.2" />`;
        const qMark = isTarget
          ? `<text x="${x + w / 2}" y="${y + h / 2 + 1.4}" text-anchor="middle" font-size="3.8" font-weight="800" fill="#ffffff">?</text>`
          : '';
        return `${shapeTag}${qMark}`;
      })
      .join('');

    return `<svg class="kortex-io-svg" viewBox="0 0 100 100" preserveAspectRatio="none">${shapes}</svg>`;
  };

  // Extract src if rawImg is an <img> tag or plain filename/url (strip any legacy ?token= query param!)
  const srcMatch = /src\s*=\s*["']([^"']+)["']/i.exec(rawImg);
  let rawSrc = (srcMatch ? srcMatch[1] : rawImg.trim()).replace(/[?&]token=[^&]+/gi, '');
  if (/^\s*(?:javascript|vbscript):/i.test(rawSrc)) {
    rawSrc = '';
  }
  const safeSrcAttr = escapeHtmlAttr(rawSrc);

  const wrapHtml = (isBack: boolean) => `
    ${header ? `<div class="io-header">${header}</div>` : ''}
    <div class="kortex-io-stage">
      <img src="${safeSrcAttr}" alt="Image Occlusion" class="kortex-io-img" />
      ${buildSvgOverlay(isBack)}
    </div>
    ${
      isBack
        ? `<div class="io-controls"><button type="button" class="kortex-io-toggle-btn">Alternar Máscaras</button></div>${
            backExtra ? `<hr id="answer"><div class="io-extra">${backExtra}</div>` : ''
          }`
        : ''
    }
  `;

  const front = rewriteMediaReferences(wrapHtml(false), mediaBaseUrl);
  const back = rewriteMediaReferences(wrapHtml(true), mediaBaseUrl);

  return {
    questionHtml: front.html,
    answerHtml: back.html,
    css: DEFAULT_CARD_CSS,
    audioFilesFront: front.audioFiles,
    audioFilesBack: back.audioFiles,
    typingExpectedAnswer: null,
  };
}

const PLAY_SVG_ICON =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true" style="display:block;margin-left:1.5px"><path d="M7.5 5.6C7.5 4.72 8.48 4.19 9.22 4.67L18.42 10.67C19.09 11.11 19.09 12.09 18.42 12.53L9.22 18.53C8.48 19.01 7.5 18.48 7.5 17.6V5.6Z"/></svg>';

const SPEAKER_SVG_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';

/**
 * Strips inline white background highlights pasted from desktop editors so dark mode never shows a white strip.
 */
export function sanitizeInlineWhiteBackgrounds(html: string): string {
  return html
    .replace(
      /\bbackground(?:-color)?\s*:\s*(?:#fff(?:fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*1(?:\.0+)?\s*\))\s*;?/gi,
      'background-color: transparent;'
    )
    .replace(/\bbgcolor\s*=\s*["']?(?:#fff(?:fff)?|white)["']?/gi, '');
}

function rewriteMediaReferences(
  html: string,
  mediaBaseUrl: string
): { html: string; audioFiles: string[] } {
  const audioFiles: string[] = [];
  const seenButtons = new Set<string>();
  const normalizedBase = mediaBaseUrl.replace(/\/$/, '');

  let rewritten = html.replace(SOUND_TAG_RE, (_m, rawFile) => {
    const filename = String(rawFile).trim();
    if (!filename) return '';
    if (!audioFiles.includes(filename)) {
      audioFiles.push(filename);
    }
    if (seenButtons.has(filename)) {
      return '';
    }
    seenButtons.add(filename);
    const src = escapeHtmlAttr(`${normalizedBase}/${encodeURIComponent(filename)}`);
    return `<button type="button" class="kortex-audio-btn" data-audio-src="${src}" title="Reproduzir áudio">${PLAY_SVG_ICON}</button>`;
  });

  rewritten = rewritten.replace(
    /(<img\b[^>]*?\bsrc\s*=\s*["'])(?!https?:|data:|blob:|\/)([^"']+)(["'])/gi,
    (_m, prefix, rawSrc, suffix) => {
      const decoded = safeDecodeURIComponent(String(rawSrc).trim());
      return `${prefix}${escapeHtmlAttr(`${normalizedBase}/${encodeURIComponent(decoded)}`)}${suffix}`;
    }
  );

  // When running inside cross-origin native shells (`normalizedBase` has an https?:// origin),
  // rewrite leading `/api/media/...` image URLs so they resolve against the remote server instead of local origin.
  if (/^https?:\/\//i.test(normalizedBase)) {
    rewritten = rewritten.replace(
      /(<img\b[^>]*?\bsrc\s*=\s*["'])\/api\/media\/([^"']+)(["'])/gi,
      (_m, prefix, rawPath, suffix) => `${prefix}${escapeHtmlAttr(`${normalizedBase}/${rawPath}`)}${suffix}`
    );
  }

  return { html: rewritten, audioFiles };
}

/**
 * Renders Front & Back HTML of any Anki card (Normal, Reversed, Cloze, Image Occlusion, Hint, Typing, TTS, Sound, Images).
 */
export function renderCardContent(params: {
  notetype: Pick<Notetype, 'kind' | 'css' | 'fields' | 'templates'>;
  fields: string[];
  tags?: string[];
  deckName?: string;
  cardOrd: number;
  mediaBaseUrl?: string;
}): RenderedCardSides {
  const {
    notetype,
    fields,
    tags = [],
    deckName = '',
    cardOrd,
    mediaBaseUrl = '/api/media',
  } = params;

  if (notetype.kind === 'image_occlusion') {
    return renderImageOcclusionCard(fields, cardOrd, mediaBaseUrl);
  }

  const subdeck = deckName.split('::').pop() || deckName;
  const template: CardTemplateDef =
    notetype.kind === 'cloze'
      ? notetype.templates[0] || {
          ord: 0,
          name: 'Cloze',
          qfmt: '{{cloze:Texto}}',
          afmt: '{{cloze:Texto}}<br>{{Extra}}',
        }
      : notetype.templates.find((t) => t.ord === cardOrd) ||
        notetype.templates[cardOrd] ||
        notetype.templates[0] || {
          ord: 0,
          name: 'Card 1',
          qfmt: `{{${notetype.fields[0]?.name || 'Front'}}}`,
          afmt: `{{FrontSide}}<hr id="answer">{{${notetype.fields[1]?.name || 'Back'}}}`,
        };

  const fieldMap: Record<string, string> = Object.create(null);
  fieldMap.Tags = tags.join(' ');
  fieldMap.Type = notetype.kind;
  fieldMap.Deck = deckName;
  fieldMap.Subdeck = subdeck;
  fieldMap.Card = template.name;
  notetype.fields.forEach((f: NoteFieldDef, idx: number) => {
    fieldMap[f.name] = fields[f.ord ?? idx] ?? '';
  });

  let typingExpectedAnswer: string | null = null;
  const targetClozeNum = cardOrd + 1;
  const frontSideSentinel = '\uE000KORTEX_FRONTSIDE_SENTINEL\uE001';

  const expandTokens = (rawTpl: string, isBack: boolean, frontHtmlRendered = ''): string => {
    let html = processConditionals(rawTpl, fieldMap);
    if (isBack) {
      // Substitute sentinel BEFORE token expansion so literal `{{...}}` inside FrontSide is never double-expanded
      html = html.replace(/\{\{FrontSide\}\}/gi, frontSideSentinel);
    }

    html = html.replace(/\{\{([^#/}^][^}]*)\}\}/g, (_m, tokenRaw) => {
      const token = String(tokenRaw).trim();

      // Anki TTS tag: {{tts pt_BR:Frente}} or {{tts en_US voices=...:Front}}
      if (/^tts\s+/i.test(token)) {
        const colonPos = token.indexOf(':');
        if (colonPos > 0) {
          const headerPart = token.slice(3, colonPos).trim();
          const langCode = escapeHtmlAttr((headerPart.split(/\s+/)[0] || 'pt-BR').replace('_', '-'));
          const fld = token.slice(colonPos + 1).trim();
          const textPlain = stripHtmlForCheck(getOwnField(fieldMap, fld) ?? '');
          if (!textPlain) return '';
          const escaped = escapeHtmlAttr(textPlain);
          return `<button type="button" class="kortex-tts-btn" data-tts-lang="${langCode}" data-tts-text="${escaped}" title="Ouvir pronúncia (${langCode})">${SPEAKER_SVG_ICON}</button>`;
        }
      }

      const colonIdx = token.indexOf(':');
      const filter = colonIdx >= 0 ? token.slice(0, colonIdx).trim().toLowerCase() : '';
      const fieldName = colonIdx >= 0 ? token.slice(colonIdx + 1).trim() : token;
      const rawValue = getOwnField(fieldMap, fieldName) ?? '';

      if (filter === 'cloze') {
        return renderClozeField(rawValue, targetClozeNum, isBack);
      }
      if (filter === 'type') {
        typingExpectedAnswer = stripHtmlForCheck(rawValue);
        return isBack
          ? `<div class="kortex-type-slot" data-expected="${escapeHtmlAttr(encodeURIComponent(typingExpectedAnswer))}"></div>`
          : `<div class="kortex-type-input-placeholder" data-type-field="${escapeHtmlAttr(fieldName)}"></div>`;
      }
      if (filter === 'hint') {
        if (!stripHtmlForCheck(rawValue)) return '';
        return `<details class="kortex-hint"><summary>${escapeHtmlAttr(fieldName)}</summary><div class="kortex-hint-body">${rawValue}</div></details>`;
      }
      if (filter === 'text') {
        return escapeHtmlAttr(stripHtmlForCheck(rawValue));
      }
      if (filter === 'furigana') {
        return rawValue.replace(/([^\s[]+)\[([^\]]+)\]/g, '<ruby>$1<rt>$2</rt></ruby>');
      }
      if (filter === 'kanji') {
        return rawValue.replace(/([^\s[]+)\[([^\]]+)\]/g, '$1');
      }
      if (filter === 'kana') {
        return rawValue.replace(/([^\s[]+)\[([^\]]+)\]/g, '$2');
      }
      return rawValue;
    });

    // Second pass: expand any inline `{{tts lang:FieldOrText}}` tags embedded inside field values
    html = html.replace(/\{\{tts\s+([^:}]+):([^}]+)\}\}/gi, (_m, rawLang, rawTarget) => {
      const langCode = escapeHtmlAttr((String(rawLang).trim().split(/\s+/)[0] || 'pt-BR').replace('_', '-'));
      const targetKey = String(rawTarget).trim();
      const ownVal = getOwnField(fieldMap, targetKey);
      const resolvedText =
        ownVal !== undefined
          ? stripHtmlForCheck(ownVal.replace(/\{\{tts[^}]+\}\}/gi, ''))
          : stripHtmlForCheck(targetKey);
      if (!resolvedText) return '';
      const escaped = escapeHtmlAttr(resolvedText);
      return `<button type="button" class="kortex-tts-btn" data-tts-lang="${langCode}" data-tts-text="${escaped}" title="Ouvir pronúncia (${langCode})">${SPEAKER_SVG_ICON}</button>`;
    });

    if (isBack && html.includes(frontSideSentinel)) {
      // Callback avoids `$&` / `$$` special replacement sequences in frontHtmlRendered
      html = html.split(frontSideSentinel).join(frontHtmlRendered);
    }

    return html;
  };

  const rawFront = expandTokens(template.qfmt, false);
  const cleanFrontForBack = rawFront.replace(
    /<div class="kortex-type-input-placeholder"[^>]*><\/div>/g,
    ''
  );
  const rawBack = expandTokens(template.afmt, true, cleanFrontForBack);
  // Extract ONLY new audio tags introduced on the back side (excluding {{FrontSide}})
  const rawBackWithoutFront = expandTokens(template.afmt, true, '');

  const frontMedia = rewriteMediaReferences(rawFront, mediaBaseUrl);
  const backMedia = rewriteMediaReferences(rawBack, mediaBaseUrl);
  const backOnlyMedia = rewriteMediaReferences(rawBackWithoutFront, mediaBaseUrl);

  return {
    questionHtml: frontMedia.html,
    answerHtml: backMedia.html,
    css: notetype.css || DEFAULT_CARD_CSS,
    audioFilesFront: frontMedia.audioFiles,
    audioFilesBack: backOnlyMedia.audioFiles,
    typingExpectedAnswer,
  };
}

export const DEFAULT_CARD_CSS = `
.card {
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  font-size: 1.25rem;
  line-height: 1.65;
  text-align: center;
  word-wrap: break-word;
}
.cloze-blank {
  font-weight: 700;
  padding: 0.1em 0.45em;
  border-radius: 0.4em;
  background: rgba(94, 234, 212, 0.18);
  color: var(--accent-color, #5eead4);
}
.cloze-active {
  font-weight: 700;
  color: var(--accent-color, #5eead4);
  text-decoration: underline;
  text-underline-offset: 4px;
}
hr#answer {
  border: none;
  border-top: 1px solid rgba(148, 163, 184, 0.28);
  margin: 1.25rem 0;
}
img {
  max-width: 100%;
  max-height: 420px;
  border-radius: 12px;
  margin: 0.5rem auto;
  display: inline-block;
}
.kortex-audio-btn, .kortex-tts-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 1px solid rgba(94, 234, 212, 0.35);
  background: rgba(94, 234, 212, 0.14);
  color: inherit;
  cursor: pointer;
  margin: 4px 6px;
  vertical-align: middle;
  transition: transform 0.14s ease, background-color 0.14s ease;
}
.kortex-audio-btn:hover, .kortex-tts-btn:hover {
  transform: scale(1.06);
  background: rgba(94, 234, 212, 0.25);
}
.kortex-io-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid rgba(94, 234, 212, 0.4);
  background: rgba(94, 234, 212, 0.14);
  color: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  margin: 4px;
}
.kortex-hint {
  margin-top: 0.75rem;
  font-size: 0.95rem;
  opacity: 0.9;
}
.kortex-io-stage {
  position: relative;
  display: inline-block;
  max-width: 100%;
  line-height: 0;
}
.kortex-io-img {
  display: block;
  margin: 0;
  max-width: 100%;
  max-height: 440px;
  border-radius: 12px;
}
.kortex-io-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.io-mask-target {
  fill: #ff6b6b;
  stroke: #b91c1c;
  stroke-width: 0.45;
}
.io-mask-other {
  fill: #fde68a;
  stroke: #b45309;
  stroke-width: 0.35;
}
.io-mask-revealed {
  fill: rgba(56, 189, 248, 0.12);
  stroke: #38bdf8;
  stroke-width: 0.55;
  stroke-dasharray: 1.5 1;
}
.kortex-io-masks-hidden .io-mask {
  opacity: 0 !important;
}
.io-header {
  font-weight: 700;
  margin-bottom: 0.6rem;
}
.io-controls {
  margin-top: 0.65rem;
}
`;

export function createStockNotetypes(nowMs = Date.now()): Notetype[] {
  return [
    {
      id: 'nt-basic',
      name: 'Básico',
      kind: 'normal',
      css: DEFAULT_CARD_CSS,
      fields: [
        { ord: 0, name: 'Frente' },
        { ord: 1, name: 'Verso' },
      ],
      templates: [
        {
          ord: 0,
          name: 'Cartão 1',
          qfmt: '{{Frente}}',
          afmt: '{{FrontSide}}<hr id="answer">{{Verso}}',
        },
      ],
      updatedAt: nowMs,
      usn: 0,
    },
    {
      id: 'nt-basic-reversed',
      name: 'Básico (e cartão invertido)',
      kind: 'normal',
      css: DEFAULT_CARD_CSS,
      fields: [
        { ord: 0, name: 'Frente' },
        { ord: 1, name: 'Verso' },
      ],
      templates: [
        {
          ord: 0,
          name: 'Frente → Verso',
          qfmt: '{{Frente}}',
          afmt: '{{FrontSide}}<hr id="answer">{{Verso}}',
        },
        {
          ord: 1,
          name: 'Verso → Frente',
          qfmt: '{{Verso}}',
          afmt: '{{FrontSide}}<hr id="answer">{{Frente}}',
        },
      ],
      updatedAt: nowMs,
      usn: 0,
    },
    {
      id: 'nt-basic-optional',
      name: 'Básico (cartão invertido opcional)',
      kind: 'normal',
      css: DEFAULT_CARD_CSS,
      fields: [
        { ord: 0, name: 'Frente' },
        { ord: 1, name: 'Verso' },
        { ord: 2, name: 'Adicionar Invertido' },
      ],
      templates: [
        {
          ord: 0,
          name: 'Frente → Verso',
          qfmt: '{{Frente}}',
          afmt: '{{FrontSide}}<hr id="answer">{{Verso}}',
        },
        {
          ord: 1,
          name: 'Verso → Frente',
          qfmt: '{{#Adicionar Invertido}}{{Verso}}{{/Adicionar Invertido}}',
          afmt: '{{FrontSide}}<hr id="answer">{{Frente}}',
        },
      ],
      updatedAt: nowMs,
      usn: 0,
    },
    {
      id: 'nt-basic-typing',
      name: 'Básico (digite a resposta)',
      kind: 'normal',
      css: DEFAULT_CARD_CSS,
      fields: [
        { ord: 0, name: 'Frente' },
        { ord: 1, name: 'Verso' },
      ],
      templates: [
        {
          ord: 0,
          name: 'Digite a Resposta',
          qfmt: '{{Frente}}<br>{{type:Verso}}',
          afmt: '{{Frente}}<hr id="answer">{{type:Verso}}',
        },
      ],
      updatedAt: nowMs,
      usn: 0,
    },
    {
      id: 'nt-cloze',
      name: 'Omissão de Palavras (Cloze)',
      kind: 'cloze',
      css: DEFAULT_CARD_CSS,
      fields: [
        { ord: 0, name: 'Texto' },
        { ord: 1, name: 'Extra' },
      ],
      templates: [
        {
          ord: 0,
          name: 'Cloze',
          qfmt: '{{cloze:Texto}}',
          afmt: '{{cloze:Texto}}<hr id="answer">{{Extra}}',
        },
      ],
      updatedAt: nowMs,
      usn: 0,
    },
    {
      id: 'nt-image-occlusion',
      name: 'Oclusão de Imagem (Image Occlusion)',
      kind: 'image_occlusion',
      css: DEFAULT_CARD_CSS,
      fields: [
        { ord: 0, name: 'Imagem' },
        { ord: 1, name: 'Máscaras JSON' },
        { ord: 2, name: 'Cabeçalho' },
        { ord: 3, name: 'Verso Extra' },
        { ord: 4, name: 'Modo' },
      ],
      templates: [
        {
          ord: 0,
          name: 'Oclusão de Imagem',
          qfmt: '{{Imagem}}',
          afmt: '{{Imagem}}<hr id="answer">{{Verso Extra}}',
        },
      ],
      updatedAt: nowMs,
      usn: 0,
    },
  ];
}
