import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Edit3,
  Flag,
  Info,
  Lock,
  Mic,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Star,
  StickyNote,
  Swords,
  Timer,
  Undo2,
  Volume2,
} from 'lucide-react';
import {
  computeTypingDiffSegments,
  getLanguagePack,
  previewCardRatings,
  readableTextOn,
  renderCardContent,
  sanitizeInlineWhiteBackgrounds,
  type Card,
  type CardFlag,
  type Deck,
  type DeckConfig,
  type FlagIconKind,
  type Note,
  type Notetype,
  type ReviewerActionId,
  type ReviewRating,
  type UserSettings,
} from '@kortex/shared';
import { getMediaBaseUrl, resolveMediaUrl } from '../lib/apiClient.js';
import {
  hydrateContainerOfflineMedia,
  resolveOfflineAwareMediaUrl,
} from '../lib/offlineMediaCache.js';
import { sanitizeCardCss, sanitizeCardHtml } from '../lib/sanitizeHtml.js';
import { playPomodoroChime, setAmbientSoundscape } from '../lib/soundEngine.js';

interface ReviewerScreenProps {
  queue: Card[];
  queueCounts: {
    newCount: number;
    learnCount: number;
    reviewCount: number;
    buriedCount: number;
    nextLearningDueMs: number | null;
  };
  activeDeckConfig: DeckConfig;
  decks: Deck[];
  notes: Note[];
  notetypes: Notetype[];
  settings: UserSettings;
  studiedTodayTotal: number;
  onExit: () => void;
  onAnswer: (
    card: Card,
    rating: ReviewRating,
    durationMs: number,
    comboMultiplier?: number
  ) => Promise<{ becameLeech?: boolean; leechSuspended?: boolean }>;
  onUnlockAchievement?: (achId: string) => void;
  onToggleGlobalPomodoro?: () => void;
  onUndoLast: () => Promise<void>;
  canUndo: boolean;
  onCardAction: (
    card: Card,
    action: { flags?: CardFlag; suspended?: boolean; buried?: boolean; reset?: boolean }
  ) => Promise<void>;
  onNoteAction: (
    noteId: string,
    action: { buried?: boolean; suspended?: boolean; toggleMarked?: boolean }
  ) => Promise<void>;
  onOpenCardInfo: (card: Card) => void;
  onEditNote: (note: Note) => void;
  onDeleteNote: (noteId: string) => Promise<void>;
  onQuickHashiNote: (title: string, content: string, cardId: string, deckId: string) => Promise<void>;
}

const FLAG_COLORS: Record<CardFlag, string> = {
  0: 'transparent',
  1: '#ef4444',
  2: '#f97316',
  3: '#22c55e',
  4: '#3b82f6',
  5: '#ec4899',
  6: '#14b8a6',
  7: '#a855f7',
};

const FLAG_ICON_MAP: Record<FlagIconKind, string> = {
  flag: '⚑',
  star: '★',
  bookmark: '🔖',
  flame: '🔥',
  bolt: '⚡',
  heart: '♥',
  sparkle: '✦',
};

const ONIGIRI_PASTEL_BUTTONS: Record<ReviewRating, { bg: string; fg: string; border: string }> = {
  1: { bg: '#ffcccb', fg: '#78201e', border: '#f49795' },
  2: { bg: '#ffd699', fg: '#734b0c', border: '#f5b85c' },
  3: { bg: '#90ee90', fg: '#165b16', border: '#65d465' },
  4: { bg: '#add8e6', fg: '#12485b', border: '#7dc0d6' },
};

function renderLatexInline(html: string): string {
  // Clean lightweight math presentation for \( ... \) and \[ ... \]
  return html
    .replace(/\\\[([\s\S]*?)\\\]/g, '<div class="kortex-math-block">$1</div>')
    .replace(/\\\(([\s\S]*?)\\\)/g, '<span class="kortex-math-inline">$1</span>');
}

const PC_SPEED_STEPS = [0.75, 0.85, 1.0, 1.15, 1.25];
const PC_WAVEFORM_HEIGHTS = [
  18, 22, 18, 38, 68, 36, 86, 44, 100, 80, 56, 36, 90, 68, 84, 52, 74, 40, 26, 18, 22, 18,
];

function stripStrayAudioButtonsFromPcHtml(html: string): string {
  return html
    .replace(/<button[^>]*class="[^"]*(?:kortex|omusubi)-audio-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/(?:<br\s*\/?>\s*){3,}/gi, '<br><br>')
    .replace(/^(?:\s|<br\s*\/?>)+/i, '')
    .replace(/(?:\s|<br\s*\/?>)+$/i, '')
    .trim();
}

const ShadowCardCanvas: React.FC<{
  html: string;
  css: string;
  cardScalePct: number;
  isDark: boolean;
  preserveOriginalCss: boolean;
  hideInlineAudioButtons?: boolean;
  onPlayAudioSrc: (src: string, onEnd?: () => void, onError?: () => void) => void;
  typingInput: string;
  onTypingChange: (v: string) => void;
  expectedTyping: string | null;
  revealed: boolean;
}> = ({
  html,
  css,
  cardScalePct,
  isDark,
  preserveOriginalCss,
  hideInlineAudioButtons = false,
  onPlayAudioSrc,
  typingInput,
  onTypingChange,
  expectedTyping,
  revealed,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onPlayRef = useRef(onPlayAudioSrc);
  onPlayRef.current = onPlayAudioSrc;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });

    const baseHtml = hideInlineAudioButtons ? stripStrayAudioButtonsFromPcHtml(html) : html;
    const sanitizedHtml =
      isDark && !preserveOriginalCss ? sanitizeInlineWhiteBackgrounds(baseHtml) : baseHtml;
    const processedHtml = sanitizeCardHtml(renderLatexInline(sanitizedHtml));
    const themeOverrideCss = !preserveOriginalCss
      ? `
        .card, .card.nightMode, .card.night_mode {
          background: transparent !important;
          background-color: transparent !important;
          color: inherit !important;
          box-shadow: none !important;
        }
        .card *[style*="background-color: rgb(255, 255, 255)"],
        .card *[style*="background-color:#fff"],
        .card *[style*="background-color: #fff"],
        .card *[style*="background-color: white"] {
          background-color: transparent !important;
          color: inherit !important;
        }
        ${
          isDark
            ? `
        .card *[style*="color: rgb(0, 0, 0)"],
        .card *[style*="color:#000"],
        .card *[style*="color: #000"],
        .card *[style*="color: black"] {
          color: inherit !important;
        }
        `
            : ''
        }
      `
      : '';

    const kortexControlsCss = `
      @keyframes kortexAudioPulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(94, 234, 212, 0.35); }
        50% { box-shadow: 0 0 0 5px rgba(94, 234, 212, 0); }
      }
      .card .kortex-audio-btn,
      .card .kortex-tts-btn,
      .card .omusubi-audio-btn,
      .card .omusubi-tts-btn {
        appearance: none;
        -webkit-appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        min-width: 30px;
        padding: 0;
        margin: 0 5px;
        border-radius: 9999px;
        border: 1px solid ${isDark ? 'rgba(94, 234, 212, 0.34)' : 'rgba(13, 148, 136, 0.28)'};
        background: ${isDark ? 'rgba(94, 234, 212, 0.14)' : 'rgba(13, 148, 136, 0.10)'};
        color: ${isDark ? 'var(--accent-color, #5eead4)' : '#0f766e'};
        cursor: pointer;
        vertical-align: -5px;
        line-height: 1;
        outline: none;
        box-shadow: 0 1px 4px rgba(0, 0, 0, ${isDark ? '0.28' : '0.08'});
        transition: transform 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
      }
      .card .kortex-audio-btn:hover,
      .card .kortex-tts-btn:hover,
      .card .omusubi-audio-btn:hover,
      .card .omusubi-tts-btn:hover {
        transform: scale(1.08);
        background: ${isDark ? 'rgba(94, 234, 212, 0.26)' : 'rgba(13, 148, 136, 0.18)'};
        border-color: ${isDark ? 'rgba(94, 234, 212, 0.65)' : 'rgba(15, 118, 110, 0.55)'};
      }
      .card .kortex-audio-btn:active,
      .card .kortex-tts-btn:active,
      .card .omusubi-audio-btn:active,
      .card .omusubi-tts-btn:active {
        transform: scale(0.94);
      }
      .card .kortex-audio-btn.is-playing,
      .card .kortex-tts-btn.is-playing,
      .card .omusubi-audio-btn.is-playing,
      .card .omusubi-tts-btn.is-playing {
        background: ${isDark ? 'rgba(94, 234, 212, 0.32)' : 'rgba(15, 118, 110, 0.20)'};
        border-color: ${isDark ? '#5eead4' : '#0f766e'};
        animation: kortexAudioPulse 1.2s ease-in-out infinite;
      }
      .card .kortex-audio-btn svg,
      .card .kortex-tts-btn svg,
      .card .omusubi-audio-btn svg,
      .card .omusubi-tts-btn svg {
        pointer-events: none;
        flex-shrink: 0;
      }
      .card .kortex-io-toggle-btn,
      .card .omusubi-io-toggle-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 14px;
        border-radius: 9999px;
        border: 1px solid rgba(94, 234, 212, 0.4);
        background: rgba(94, 234, 212, 0.14);
        color: inherit;
        font-size: 0.85rem;
        font-weight: 600;
        cursor: pointer;
        margin: 4px;
      }
      .card .kortex-io-masks-hidden .kortex-io-svg,
      .card .omusubi-io-masks-hidden .omusubi-io-svg {
        opacity: 0;
        transition: opacity 0.18s ease;
      }
      .card .kortex-hint,
      .card .omusubi-hint {
        margin-top: 0.75rem;
        font-size: 0.95rem;
        opacity: 0.9;
      }
      .card {
        text-align: center;
        line-height: 1.55;
        font-size: clamp(1.22rem, 2.2vw, 1.62rem);
        font-weight: 500;
        letter-spacing: -0.01em;
        word-break: break-word;
      }
      .card u {
        text-decoration-color: var(--accent-color, #89b4fa);
        text-decoration-thickness: 2px;
        text-underline-offset: 4px;
      }
      .card hr,
      .card hr#answer {
        border: 0;
        height: 1px;
        margin: 1.35rem auto;
        max-width: 72%;
        background: linear-gradient(
          90deg,
          transparent,
          ${isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(15, 23, 42, 0.18)'},
          transparent
        );
      }
      .card img {
        max-width: 100%;
        max-height: 300px;
        border-radius: 14px;
        margin: 0.65rem auto;
        box-shadow: 0 8px 24px rgba(0, 0, 0, ${isDark ? '0.32' : '0.1'});
      }
      .card .cloze-blank {
        display: inline-block;
        padding: 0.05em 0.45em;
        border-radius: 8px;
        background: ${isDark ? 'rgba(137, 180, 250, 0.18)' : 'rgba(59, 130, 246, 0.14)'};
        color: var(--accent-color, #89b4fa);
        font-weight: 700;
      }
      .card .cloze-active {
        display: inline-block;
        padding: 0.05em 0.45em;
        border-radius: 8px;
        background: ${isDark ? 'rgba(74, 222, 128, 0.18)' : 'rgba(22, 163, 74, 0.14)'};
        color: ${isDark ? '#86efac' : '#15803d'};
        font-weight: 700;
      }
    `;

    const safeScalePct = Number.isFinite(cardScalePct)
      ? Math.min(250, Math.max(50, Math.round(cardScalePct)))
      : 100;
    const styleEl = document.createElement('style');
    styleEl.textContent = `
      :host {
        display: block;
        width: 100%;
        color: inherit;
        font-family: var(--font-main, 'Poppins', system-ui, sans-serif);
        font-size: ${safeScalePct}%;
      }
      .kortex-math-block,
      .omusubi-math-block {
        font-family: 'Cambria Math', 'Times New Roman', serif;
        font-size: 1.2em;
        font-style: italic;
        margin: 0.75rem auto;
        padding: 0.5rem 1rem;
        border-radius: 10px;
        background: rgba(148, 163, 184, 0.12);
        display: inline-block;
      }
      .kortex-math-inline,
      .omusubi-math-inline {
        font-family: 'Cambria Math', 'Times New Roman', serif;
        font-style: italic;
        padding: 0 0.2em;
      }
      ${sanitizeCardCss(css)}
      ${themeOverrideCss}
      ${kortexControlsCss}
    `;

    const cardEl = document.createElement('div');
    cardEl.className = `card ${isDark ? 'nightMode night_mode' : ''}`;
    cardEl.innerHTML = processedHtml;
    shadow.replaceChildren(styleEl, cardEl);

    // Wire [sound:...] buttons through singleton audio player (prevents overlapping audio)
    shadow
      .querySelectorAll<HTMLButtonElement>('.kortex-audio-btn, .omusubi-audio-btn')
      .forEach((btn) => {
        btn.onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const rawSrc = btn.getAttribute('data-audio-src') || '';
          if (rawSrc) {
            shadow
              .querySelectorAll<HTMLButtonElement>(
                '.kortex-audio-btn.is-playing, .omusubi-audio-btn.is-playing'
              )
              .forEach((b) => b.classList.remove('is-playing'));
            btn.classList.add('is-playing');
            onPlayRef.current(
              resolveMediaUrl(rawSrc),
              () => btn.classList.remove('is-playing'),
              () => btn.classList.remove('is-playing')
            );
          }
        };
      });

    // Wire {{tts lang:Field}} buttons
    shadow
      .querySelectorAll<HTMLButtonElement>('.kortex-tts-btn, .omusubi-tts-btn')
      .forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const text = btn.getAttribute('data-tts-text') || '';
          const lang = btn.getAttribute('data-tts-lang') || 'pt-BR';
          if (text && typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(text);
            utter.lang = lang;
            window.speechSynthesis.speak(utter);
          }
        };
      });

    // Wire Image Occlusion Toggle Masks button
    shadow
      .querySelectorAll<HTMLButtonElement>('.kortex-io-toggle-btn, .omusubi-io-toggle-btn')
      .forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const stage = shadow.querySelector('.kortex-io-stage, .omusubi-io-stage');
          stage?.classList.toggle('kortex-io-masks-hidden');
          stage?.classList.toggle('omusubi-io-masks-hidden');
        };
      });

    const cleanupOfflineMedia = hydrateContainerOfflineMedia(shadow);
    return () => {
      cleanupOfflineMedia();
    };
  }, [html, css, cardScalePct, isDark, preserveOriginalCss, hideInlineAudioButtons]);

  const diffSegments = useMemo(() => {
    if (!revealed || expectedTyping === null) return [];
    return computeTypingDiffSegments(typingInput.trim(), expectedTyping.trim());
  }, [revealed, expectedTyping, typingInput]);

  return (
    <div className="w-full space-y-4">
      <div ref={hostRef} className="w-full" />

      {expectedTyping !== null && !revealed && (
        <div className="max-w-md mx-auto pt-2" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            data-kortex-typing-input="true"
            value={typingInput}
            onChange={(e) => onTypingChange(e.target.value)}
            placeholder="Digite a resposta exata..."
            autoFocus
            className="oni-input w-full px-4 py-2.5 text-center text-sm"
          />
        </div>
      )}

      {expectedTyping !== null && revealed && (
        <div
          className="max-w-md mx-auto p-3.5 rounded-xl text-xs text-center border space-y-1.5"
          style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          <div className="font-mono text-sm tracking-wide">
            {diffSegments.length === 0 ? (
              <span className="text-rose-400">(em branco)</span>
            ) : (
              diffSegments.map((seg, idx) => (
                <span
                  key={idx}
                  className={
                    seg.status === 'match'
                      ? 'bg-emerald-500/25 text-emerald-300 px-0.5 rounded'
                      : seg.status === 'wrong'
                      ? 'bg-rose-500/30 text-rose-300 line-through px-0.5 rounded'
                      : 'bg-amber-500/25 text-amber-300 underline px-0.5 rounded'
                  }
                >
                  {seg.char}
                </span>
              ))
            )}
          </div>
          <div className="opacity-80">
            Resposta correta: <b className="font-mono">{expectedTyping}</b>
          </div>
        </div>
      )}
    </div>
  );
};

export const ReviewerScreen: React.FC<ReviewerScreenProps> = ({
  queue,
  queueCounts,
  activeDeckConfig,
  decks,
  notes,
  notetypes,
  settings,
  studiedTodayTotal,
  onExit,
  onAnswer,
  onUndoLast,
  canUndo,
  onCardAction,
  onNoteAction,
  onOpenCardInfo,
  onEditNote,
  onDeleteNote,
  onQuickHashiNote,
  onUnlockAchievement,
  onToggleGlobalPomodoro,
}) => {
  const [revealed, setRevealed] = useState(false);
  const [typingInput, setTypingInput] = useState('');
  const [cardStartedAt, setCardStartedAt] = useState<number>(Date.now());
  const [elapsedCardSec, setElapsedCardSec] = useState<number>(0);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [comboStreak, setComboStreak] = useState(0);
  const [bossDamagePct, setBossDamagePct] = useState(0);
  const [bossesDefeated, setBossesDefeated] = useState(0);
  const sessionStartMsRef = useRef<number>(Date.now());
  const [initialQueueTotal] = useState(() => Math.max(1, queue.length));
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [hoveredBtn, setHoveredBtn] = useState<ReviewRating | null>(null);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [flagMenuOpen, setFlagMenuOpen] = useState(false);
  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [pomodoroRunning, setPomodoroRunning] = useState(false);
  const [pomodoroSecondsLeft, setPomodoroSecondsLeft] = useState(
    (settings.pomodoroWorkMinutes || 25) * 60
  );
  const [hashiOpen, setHashiOpen] = useState(false);
  const [hashiText, setHashiText] = useState('');

  // Focus Dango Anti-Sabotage Guard
  const [dangoPinPrompt, setDangoPinPrompt] = useState(false);
  const [dangoPinInput, setDangoPinInput] = useState('');

  // Voice Self-Check Recorder (Anki `V` shortcut)
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceBlobUrl, setVoiceBlobUrl] = useState<string | null>(null);
  const voiceRecRef = useRef<MediaRecorder | null>(null);

  // Slideshow index
  const [slideIdx, setSlideIdx] = useState(0);

  const langPack = getLanguagePack(settings.language);
  const revStyle = settings.reviewerStyle;
  const immersion = settings.immersion;

  // Singleton Audio controller + synchronous card-transition reset (prevents double audio on card start!)
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioRevokeRef = useRef<(() => void) | null>(null);
  const audioRequestSeqRef = useRef(0);
  const lastAutoPlayedSideRef = useRef<string>('');
  const isGradingRef = useRef(false);
  const voiceBlobUrlRef = useRef<string | null>(null);
  voiceBlobUrlRef.current = voiceBlobUrl;

  const isDarkTheme = useMemo(() => {
    if (settings.themeMode === 'dark') return true;
    if (settings.themeMode === 'light') return false;
    return typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
      : true;
  }, [settings.themeMode]);

  const currentCard = queue[0];
  const cardIdentityKey = currentCard
    ? `${currentCard.id}:${currentCard.reps}:${currentCard.updatedAt}`
    : 'empty';
  const [trackedCardKey, setTrackedCardKey] = useState(cardIdentityKey);
  let effectiveRevealed = revealed;
  if (trackedCardKey !== cardIdentityKey) {
    setTrackedCardKey(cardIdentityKey);
    setRevealed(false);
    setTypingInput('');
    setCardStartedAt(Date.now());
    setElapsedCardSec(0);
    setMoreMenuOpen(false);
    setFlagMenuOpen(false);
    effectiveRevealed = false;
  }

  const currentNote = useMemo(
    () => (currentCard ? notes.find((n) => n.id === currentCard.noteId) : undefined),
    [currentCard, notes]
  );
  const currentNotetype = useMemo(
    () =>
      currentNote
        ? notetypes.find((nt) => nt.id === currentNote.notetypeId) || notetypes[0]
        : undefined,
    [currentNote, notetypes]
  );
  const currentDeck = useMemo(
    () => (currentCard ? decks.find((d) => d.id === currentCard.deckId) : undefined),
    [currentCard, decks]
  );

  const rendered = useMemo(() => {
    if (!currentCard || !currentNote || !currentNotetype) return null;
    return renderCardContent({
      notetype: currentNotetype,
      fields: currentNote.fields,
      tags: currentNote.tags,
      deckName: currentDeck?.name || '',
      cardOrd: currentCard.ord,
      mediaBaseUrl: getMediaBaseUrl(),
    });
  }, [currentCard?.id, currentCard?.ord, currentNote, currentNotetype, currentDeck?.name]);

  const previews = useMemo(() => {
    if (!currentCard) return null;
    return previewCardRatings(
      currentCard,
      {
        ...activeDeckConfig,
        desiredRetention: activeDeckConfig.desiredRetention || settings.desiredRetention,
      },
      Date.now(),
      settings.language || 'pt-BR'
    );
  }, [currentCard, activeDeckConfig, settings.desiredRetention, settings.language]);

  useEffect(() => {
    return () => {
      audioRequestSeqRef.current += 1;
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      if (activeAudioRevokeRef.current) {
        activeAudioRevokeRef.current();
        activeAudioRevokeRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (voiceRecRef.current && voiceRecRef.current.state !== 'inactive') {
        try {
          voiceRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (voiceBlobUrlRef.current) {
        URL.revokeObjectURL(voiceBlobUrlRef.current);
        voiceBlobUrlRef.current = null;
      }
    };
  }, []);

  // Card elapsed timer + Anki Auto-Advance
  useEffect(() => {
    if (!currentCard) return;
    const timer = window.setInterval(() => {
      setElapsedCardSec((prev) => {
        const next = prev + 1;
        if (
          !revealed &&
          activeDeckConfig.autoShowAnswerSeconds > 0 &&
          next >= activeDeckConfig.autoShowAnswerSeconds
        ) {
          setRevealed(true);
          return 0;
        }
        if (
          revealed &&
          activeDeckConfig.autoGradeSeconds > 0 &&
          next >= activeDeckConfig.autoGradeSeconds
        ) {
          const action = activeDeckConfig.autoGradeAction;
          if (action === 'good') void handleGrade(3);
          else if (action === 'again') void handleGrade(1);
          else if (action === 'bury') void onCardAction(currentCard, { buried: true });
          else showNotification('⏰ Tempo esgotado para este cartão!');
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    currentCard?.id,
    currentCard?.updatedAt,
    revealed,
    activeDeckConfig.autoShowAnswerSeconds,
    activeDeckConfig.autoGradeSeconds,
    activeDeckConfig.autoGradeAction,
  ]);

  // Wallpaper Slideshow interval
  useEffect(() => {
    const urls = revStyle?.slideshowUrls || [];
    if (urls.length <= 1) return;
    const ms = Math.max(15, revStyle?.slideshowIntervalSec || 120) * 1000;
    const id = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % urls.length);
    }, ms);
    return () => window.clearInterval(id);
  }, [revStyle?.slideshowUrls, revStyle?.slideshowIntervalSec]);

  const showNotification = useCallback(
    (msg: string) => {
      setToastMsg(msg);
      window.setTimeout(() => setToastMsg(null), revStyle?.toastDurationMs || 3800);
    },
    [revStyle?.toastDurationMs]
  );

  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioSpeed, setAudioSpeed] = useState<number>(
    settings.mobileSettings?.defaultAudioSpeed || 1.0
  );
  const [activeAudioClipIdx, setActiveAudioClipIdx] = useState(0);

  const stopActiveAudio = useCallback(() => {
    audioRequestSeqRef.current += 1;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    if (activeAudioRevokeRef.current) {
      activeAudioRevokeRef.current();
      activeAudioRevokeRef.current = null;
    }
    setIsAudioPlaying(false);
  }, []);

  const playSingleAudioUrl = useCallback(
    (url: string, onEnd?: () => void, onError?: () => void) => {
      if (!url) return;
      const reqSeq = ++audioRequestSeqRef.current;
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current.currentTime = 0;
      }
      if (activeAudioRevokeRef.current) {
        activeAudioRevokeRef.current();
        activeAudioRevokeRef.current = null;
      }
      void resolveOfflineAwareMediaUrl(url)
        .then((resolved) => {
          if (reqSeq !== audioRequestSeqRef.current || !resolved.url) {
            resolved.revoke?.();
            return;
          }
          activeAudioRevokeRef.current = resolved.revoke || null;
          const audio = new Audio(resolved.url);
          audio.playbackRate = audioSpeed;
          activeAudioRef.current = audio;
          setIsAudioPlaying(true);
          audio.onended = () => {
            setIsAudioPlaying(false);
            onEnd?.();
          };
          audio.onerror = () => {
            setIsAudioPlaying(false);
            onError?.();
            showNotification(
              'Não foi possível reproduzir o áudio. Se veio do AnkiWeb, clique em "Baixar do AnkiWeb" em Configurações → Sincronizar.'
            );
          };
          void audio.play().catch(() => {
            setIsAudioPlaying(false);
            onError?.();
          });
        })
        .catch(() => {
          if (reqSeq === audioRequestSeqRef.current) {
            setIsAudioPlaying(false);
            onError?.();
          }
        });
    },
    [audioSpeed, showNotification]
  );

  const activeSideAudioFiles = useMemo(() => {
    if (!rendered) return [] as string[];
    if (effectiveRevealed) {
      const merged = [
        ...rendered.audioFilesBack,
        ...(!activeDeckConfig.skipQuestionWhenReplaying
          ? rendered.audioFilesFront.filter((f) => !rendered.audioFilesBack.includes(f))
          : []),
      ];
      return merged;
    }
    return rendered.audioFilesFront;
  }, [rendered, effectiveRevealed, activeDeckConfig.skipQuestionWhenReplaying]);

  useEffect(() => {
    setActiveAudioClipIdx(0);
    setIsAudioPlaying(false);
  }, [cardIdentityKey, effectiveRevealed]);

  const playCardAudio = useCallback(
    (side: 'front' | 'back', manualReplay = false, clipIdx = 0) => {
      if (!rendered) return;
      const list =
        side === 'back'
          ? rendered.audioFilesBack.length > 0
            ? rendered.audioFilesBack
            : manualReplay && !activeDeckConfig.skipQuestionWhenReplaying
              ? rendered.audioFilesFront
              : []
          : rendered.audioFilesFront;
      const targetFile = list[clipIdx] || list[0];
      if (targetFile) {
        setActiveAudioClipIdx(clipIdx < list.length ? clipIdx : 0);
        playSingleAudioUrl(resolveMediaUrl(targetFile));
      }
    },
    [rendered, activeDeckConfig.skipQuestionWhenReplaying, playSingleAudioUrl]
  );

  useEffect(() => {
    if (!settings.autoPlayAudio || activeDeckConfig.disableAutoplayAudio || !rendered || !currentCard) {
      return;
    }
    const side = effectiveRevealed ? 'back' : 'front';
    const dedupeKey = `${cardIdentityKey}:${side}`;
    if (lastAutoPlayedSideRef.current === dedupeKey) return;
    lastAutoPlayedSideRef.current = dedupeKey;
    playCardAudio(side, false);
  }, [
    cardIdentityKey,
    effectiveRevealed,
    rendered,
    currentCard,
    settings.autoPlayAudio,
    activeDeckConfig.disableAutoplayAudio,
    playCardAudio,
  ]);

  useEffect(() => {
    if (!pomodoroRunning) return;
    setAmbientSoundscape(settings.studyTools?.pomodoroSoundscape || 'off');
    const id = window.setInterval(() => {
      setPomodoroSecondsLeft((s) => {
        if (s <= 1) {
          playPomodoroChime(settings.studyTools?.pomodoroChime || 'soft_bell');
          setPomodoroRunning(false);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => {
      window.clearInterval(id);
      setAmbientSoundscape('off');
    };
  }, [pomodoroRunning, settings.studyTools?.pomodoroSoundscape, settings.studyTools?.pomodoroChime]);

  const attemptExit = useCallback(() => {
    const gam = settings.gamification;
    const elapsedMinutes = Math.floor((Date.now() - sessionStartMsRef.current) / 60_000);
    const minCards = gam.focusDangoMinCards || 20;
    const minMinutes = gam.focusDangoMinMinutes || 0;
    const unmetCards = sessionReviewed < minCards;
    const unmetMinutes = minMinutes > 0 && elapsedMinutes < minMinutes;
    if (gam.enabled && gam.focusDangoEnabled && queue.length > 0 && (unmetCards || unmetMinutes)) {
      setDangoPinPrompt(true);
      return;
    }
    if (pomodoroRunning) {
      setPomodoroRunning(false);
      setAmbientSoundscape('off');
    }
    onExit();
  }, [settings.gamification, queue.length, sessionReviewed, pomodoroRunning, onExit]);

  const handleGrade = useCallback(
    async (rating: ReviewRating) => {
      if (!currentCard || isGradingRef.current) return;
      isGradingRef.current = true;
      try {
        const durationMs = Date.now() - cardStartedAt;
        const gam = settings.gamification;
        const nextCombo = rating >= 3 ? comboStreak + 1 : rating === 1 ? 0 : comboStreak;
        setComboStreak(nextCombo);

        if (gam.enabled && gam.focusComboEnabled !== false && nextCombo >= 10) {
          onUnlockAchievement?.('combo_10');
        }

        const comboMult =
          gam.enabled && gam.focusComboEnabled !== false
            ? nextCombo >= 10
              ? 1.5
              : nextCombo >= 6
                ? 1.25
                : nextCombo >= 3
                  ? 1.1
                  : 1
            : 1;

        if (gam.enabled && gam.reviewerHudMode === 'battle') {
          const hit = rating === 4 ? 25 : rating === 3 ? 18 : rating === 2 ? 8 : 0;
          if (hit > 0) {
            setBossDamagePct((prev) => {
              const total = prev + hit;
              if (total >= 100) {
                setBossesDefeated((b) => b + 1);
                showNotification(`⚔️ Boss derrotado por ${gam.companion.nickname}! +XP de Batalha!`);
                return total - 100;
              }
              return total;
            });
          }
        }

        const res = await onAnswer(currentCard, rating, durationMs, comboMult);
        const nextCount = sessionReviewed + 1;
        setSessionReviewed(nextCount);

        if (res.becameLeech) {
          showNotification(
            res.leechSuspended
              ? '🩸 Sanguessuga detectado! Cartão suspenso e marcado com tag "leech".'
              : '🩸 Sanguessuga detectado! Tag "leech" adicionada para revisão especial.'
          );
          return;
        }

        if (
          gam.enabled &&
          gam.mochiEnabled &&
          gam.mochiInterval > 0 &&
          nextCount % gam.mochiInterval === 0 &&
          gam.mochiMessages.length > 0
        ) {
          const msg = gam.mochiMessages[nextCount % gam.mochiMessages.length];
          showNotification(msg);
        }
      } finally {
        isGradingRef.current = false;
      }
    },
    [
      currentCard,
      cardStartedAt,
      comboStreak,
      onAnswer,
      onUnlockAchievement,
      sessionReviewed,
      settings.gamification,
      showNotification,
    ]
  );

  const toggleOwnVoiceCheck = useCallback(async () => {
    if (voiceRecording) {
      voiceRecRef.current?.stop();
      setVoiceRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const parts: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) parts.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(parts, { type: 'audio/webm' });
        const url = URL.createObjectURL(blob);
        if (voiceBlobUrlRef.current) {
          URL.revokeObjectURL(voiceBlobUrlRef.current);
        }
        setVoiceBlobUrl(url);
        const audio = new Audio(url);
        void audio.play().catch(() => undefined);
      };
      voiceRecRef.current = rec;
      rec.start();
      setVoiceRecording(true);
      showNotification('🎙 Gravando sua pronúncia... Pressione V novamente para ouvir!');
    } catch {
      showNotification('Microfone indisponível neste dispositivo.');
    }
  }, [voiceRecording, showNotification]);

  // Complete Anki Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        if (
          e.key === 'Enter' &&
          !revealed &&
          target.getAttribute('data-kortex-typing-input') === 'true'
        ) {
          e.preventDefault();
          setRevealed(true);
          setElapsedCardSec(0);
        }
        return;
      }

      if (!currentCard || !currentNote) return;
      const hasModifier = e.ctrlKey || e.metaKey || e.altKey;

      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && canUndo) {
        e.preventDefault();
        void onUndoLast();
        return;
      }

      if (e.ctrlKey && !e.altKey && !e.metaKey && ['0', '1', '2', '3', '4', '5', '6', '7'].includes(e.key)) {
        e.preventDefault();
        void onCardAction(currentCard, { flags: Number(e.key) as CardFlag });
        return;
      }

      if (hasModifier) return;

      if ((e.key === ' ' || e.key === 'Enter') && !revealed) {
        e.preventDefault();
        setRevealed(true);
        setElapsedCardSec(0);
      } else if ((e.key === ' ' || e.key === 'Enter') && revealed) {
        e.preventDefault();
        void handleGrade(3);
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void handleGrade(Number(e.key) as ReviewRating);
      } else if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        onEditNote(currentNote);
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        onOpenCardInfo(currentCard);
      } else if (e.key === '-') {
        e.preventDefault();
        void onCardAction(currentCard, { buried: true });
        showNotification('Cartão enterrado até amanhã.');
      } else if (e.key === '=') {
        e.preventDefault();
        void onNoteAction(currentNote.id, { buried: true });
        showNotification('Todos os cartões irmãos da nota foram enterrados.');
      } else if (e.key === '@') {
        e.preventDefault();
        void onCardAction(currentCard, { suspended: true });
        showNotification('Cartão suspenso.');
      } else if (e.key === '!') {
        e.preventDefault();
        void onNoteAction(currentNote.id, { suspended: true });
        showNotification('Nota inteira suspensa.');
      } else if (e.key === '*') {
        e.preventDefault();
        void onNoteAction(currentNote.id, { toggleMarked: true });
        showNotification('Marcador ★ da nota alternado.');
      } else if (e.key.toLowerCase() === 'r' || e.key === 'F5') {
        e.preventDefault();
        playCardAudio(effectiveRevealed ? 'back' : 'front', true);
      } else if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void toggleOwnVoiceCheck();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    revealed,
    currentCard,
    currentNote,
    handleGrade,
    playCardAudio,
    canUndo,
    onUndoLast,
    onCardAction,
    onNoteAction,
    onEditNote,
    onOpenCardInfo,
    toggleOwnVoiceCheck,
    showNotification,
  ]);

  // Authentic Onigiri Congrats Screen
  if (!currentCard || !currentNote || !rendered || !previews) {
    const nextMin =
      queueCounts.nextLearningDueMs && queueCounts.nextLearningDueMs > Date.now()
        ? Math.ceil((queueCounts.nextLearningDueMs - Date.now()) / 60_000)
        : null;

    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="onigiri-card max-w-md w-full p-8 text-center space-y-5">
          <img
            src="/assets/onigiri/nook/motivated_mochi.webp"
            alt="Parabéns"
            className="w-28 h-28 mx-auto object-contain drop-shadow-md select-none"
          />
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold">Parabéns! Baralho concluído por agora.</h2>
            <p className="text-xs opacity-75 leading-relaxed">
              Você concluiu <b>{sessionReviewed}</b> revisões nesta sessão ({studiedTodayTotal} hoje).
              {nextMin !== null && (
                <>
                  {' '}
                  Próximo cartão em aprendizagem vence em <b>{nextMin} min</b>.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="onigiri-btn-primary px-6 py-3 rounded-full text-xs shadow-lg cursor-pointer"
          >
            Voltar ao Espaço de Estudo
          </button>
        </div>
      </div>
    );
  }

  const dockMode = settings.reviewerDockMode || 'island';
  const pomoMin = String(Math.floor(pomodoroSecondsLeft / 60)).padStart(2, '0');
  const pomoSec = String(pomodoroSecondsLeft % 60).padStart(2, '0');
  const isMarked = currentNote.tags.includes('marked');

  // Header Progress Gauge calculation
  const totalScope =
    revStyle?.progressGaugeScope === 'today'
      ? Math.max(1, settings.gamification.dailyTarget || 50)
      : Math.max(initialQueueTotal, sessionReviewed + queue.length);
  const doneScope =
    revStyle?.progressGaugeScope === 'today' ? studiedTodayTotal : sessionReviewed;
  const progressPct = Math.min(100, Math.round((doneScope / totalScope) * 100));

  const gaugeLabelText = (() => {
    switch (revStyle?.progressGaugeLabel) {
      case 'percent':
        return `${progressPct}%`;
      case 'remaining':
        return `${queue.length} rest.`;
      case 'done':
        return `${doneScope} feitos`;
      case 'fraction':
      default:
        return `${doneScope}/${totalScope}`;
    }
  })();

  // Reviewer custom / slideshow / solid color background override
  const bgMode = revStyle?.bgMode || 'sync';
  const customSlideUrl =
    bgMode === 'slideshow' && revStyle?.slideshowUrls && revStyle.slideshowUrls.length > 0
      ? revStyle.slideshowUrls[slideIdx % revStyle.slideshowUrls.length]
      : bgMode === 'image' || (!revStyle?.bgMode && revStyle?.customBackground)
        ? revStyle?.customBackground || ''
        : '';
  const customSolidBg = bgMode === 'color' ? revStyle?.customBgColor || '' : '';

  const getFlagCol = (fl: CardFlag): string => {
    if (fl === 0) return 'transparent';
    return revStyle?.flagColors?.[fl] || FLAG_COLORS[fl];
  };
  const getFlagSym = (fl: CardFlag): string => {
    if (fl === 0) return '⚑';
    const k = revStyle?.flagIcons?.[fl] || 'flag';
    return FLAG_ICON_MAP[k] || '⚑';
  };

  // Toast Anchor position class
  const toastAnchorClass = (() => {
    switch (revStyle?.toastAnchor) {
      case 'top-center':
        return 'top-16 left-1/2 -translate-x-1/2';
      case 'top-left':
        return 'top-16 left-4';
      case 'bottom-right':
        return 'bottom-20 right-4';
      case 'bottom-center':
        return 'bottom-20 left-1/2 -translate-x-1/2';
      case 'bottom-left':
        return 'bottom-20 left-4';
      case 'top-right':
      default:
        return 'top-16 right-4';
    }
  })();

  // Onigimon Battle HUD stats
  const hudMode = settings.gamification.enabled
    ? settings.gamification.reviewerHudMode || 'off'
    : 'off';
  const bossHpPct = Math.max(0, 100 - bossDamagePct);

  const btnStyleMode = revStyle?.answerButtonStyle || 'dark_outline';
  const btnHeight = revStyle?.buttonHeightPx || 54;
  const btnRadius = revStyle?.buttonRadiusPx || 16;
  const btnBorderPx = revStyle?.buttonBorderPx ?? 1.5;
  const barMaxWidth = revStyle?.bottomBarMaxWidthPx || 580;
  const intervalMode = revStyle?.intervalMode || 'fixed';
  const showTimerPill =
    (activeDeckConfig.showTimer || (revStyle?.timerPosition && revStyle.timerPosition !== 'off')) &&
    revStyle?.timerPosition !== 'off';
  const visibleDockActions: ReviewerActionId[] = revStyle?.visibleDockActions || [
    'undo',
    'edit',
    'info',
    'audio',
    'flag',
    'voice',
    'hashi',
    'pomodoro',
    'more',
  ];

  const progressHiddenByDone = Boolean(revStyle?.progressHideWhenDone) && progressPct >= 100;
  const renderProgressGauge = () => {
    if (!revStyle?.progressGaugeStyle || revStyle.progressGaugeStyle === 'off' || progressHiddenByDone) {
      return null;
    }
    const barH = revStyle.progressStrokePx ?? 8;
    const barRad = revStyle.progressRadiusPx ?? 999;
    const animCls = revStyle.progressAnimated !== false ? 'transition-all duration-300' : '';
    const fillBg = revStyle.progressGradient
      ? 'linear-gradient(90deg, var(--accent-color), #34d399)'
      : 'var(--accent-color)';

    return (
      <div
        className="w-full flex items-center gap-2.5 text-[11px] font-semibold opacity-90 mx-auto"
        style={{ maxWidth: `${revStyle.progressWidthPx ?? 448}px` }}
      >
        {revStyle.progressGaugeStyle === 'bar' && (
          <div
            className="flex-1 overflow-hidden"
            style={{
              height: `${barH}px`,
              borderRadius: `${barRad}px`,
              background: 'var(--surface-input)',
            }}
          >
            <div
              className={`h-full ${animCls}`}
              style={{
                width: `${progressPct}%`,
                borderRadius: `${barRad}px`,
                background: fillBg,
              }}
            />
          </div>
        )}

        {revStyle.progressGaugeStyle === 'segments' && (
          <div
            className="flex-1 overflow-hidden flex gap-0.5"
            style={{
              height: `${barH}px`,
              borderRadius: `${barRad}px`,
              background: 'var(--surface-input)',
            }}
          >
            <div
              className={animCls}
              style={{
                width: `${(doneScope / Math.max(1, doneScope + queue.length)) * 100}%`,
                background: fillBg,
              }}
            />
            <div
              style={{
                width: `${(queueCounts.learnCount / Math.max(1, doneScope + queue.length)) * 100}%`,
                background: '#ef6461',
              }}
            />
            <div
              style={{
                width: `${(queueCounts.reviewCount / Math.max(1, doneScope + queue.length)) * 100}%`,
                background: '#38a169',
              }}
            />
            <div
              style={{
                width: `${(queueCounts.newCount / Math.max(1, doneScope + queue.length)) * 100}%`,
                background: '#3b82f6',
              }}
            />
          </div>
        )}

        {revStyle.progressGaugeStyle === 'ring' && (
          <div
            className="rounded-full border-2 flex items-center justify-center text-[8.5px] mx-auto shrink-0"
            style={{
              width: `${revStyle.progressRingSizePx ?? 24}px`,
              height: `${revStyle.progressRingSizePx ?? 24}px`,
              borderColor: 'var(--accent-color)',
            }}
          >
            {progressPct}
          </div>
        )}

        <span className="tabular-nums opacity-75 shrink-0">{gaugeLabelText}</span>
      </div>
    );
  };

  return (
    <div
      className="min-h-screen flex flex-col justify-between relative"
      style={
        customSlideUrl
          ? {
              backgroundImage: `url("${resolveMediaUrl(customSlideUrl)}")`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : customSolidBg
            ? { background: customSolidBg }
            : undefined
      }
    >
      <div
        className="flex-1 flex flex-col justify-between max-w-4xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-5 gap-3"
        style={
          revStyle?.bgBlurPx
            ? { backdropFilter: `blur(${revStyle.bgBlurPx}px)` }
            : undefined
        }
      >
        {/* Top Dock + Progress Gauge (auto-fades in Flow mode unless hovered) */}
        <header
          className={`flex flex-col items-center gap-2 transition-opacity duration-200 ${
            immersion?.flowMode ? 'opacity-15 hover:opacity-100' : ''
          }`}
        >
          {dockMode !== 'hidden' && (
          <div
            className={`flex items-center justify-between gap-1.5 transition-all ${
              dockMode === 'island'
                ? 'oni-reviewer-island px-3 py-1.5'
                : dockMode === 'minimal'
                ? 'px-2 py-1'
                : 'onigiri-card w-full px-4 py-2 rounded-2xl'
            }`}
          >
            <button
              type="button"
              onClick={attemptExit}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer"
              title="Voltar aos Baralhos"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            {dockMode !== 'minimal' && (
              <div className="text-xs font-medium px-2 truncate max-w-[140px] sm:max-w-xs opacity-85 flex items-center gap-1">
                <span>{currentDeck?.icon}</span>
                <span>{currentDeck?.name.split('::').pop()}</span>
                {isMarked && <span className="text-amber-400 font-bold">★</span>}
              </div>
            )}

            <div className="flex items-center gap-1 relative">
              {showTimerPill && revStyle?.timerPosition === 'out' && (
                <span className="px-2 py-1 rounded-full text-[11px] font-mono tabular-nums opacity-75">
                  {elapsedCardSec}s
                </span>
              )}
              {visibleDockActions.map((actKey) => {
                if (actKey === 'undo') {
                  return (
                    <button
                      key="undo"
                      type="button"
                      onClick={onUndoLast}
                      disabled={!canUndo}
                      className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] disabled:opacity-30 cursor-pointer"
                      title="Desfazer última revisão (Ctrl+Z)"
                    >
                      <Undo2 className="w-4 h-4" />
                    </button>
                  );
                }
                if (actKey === 'edit') {
                  return (
                    <button
                      key="edit"
                      type="button"
                      onClick={() => onEditNote(currentNote)}
                      className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer"
                      title="Editar Nota (E)"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  );
                }
                if (actKey === 'info') {
                  return (
                    <button
                      key="info"
                      type="button"
                      onClick={() => onOpenCardInfo(currentCard)}
                      className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer"
                      title="Informações FSRS do Cartão (I)"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  );
                }
                if (actKey === 'audio') {
                  if (rendered.audioFilesFront.length === 0 && rendered.audioFilesBack.length === 0) {
                    return null;
                  }
                  return (
                    <button
                      key="audio"
                      type="button"
                      onClick={() => playCardAudio(effectiveRevealed ? 'back' : 'front', true)}
                      className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer"
                      title="Repetir Áudio (R)"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  );
                }
                if (actKey === 'flag') {
                  return (
                    <div key="flag" className="relative">
                      <button
                        type="button"
                        onClick={() => setFlagMenuOpen((v) => !v)}
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer"
                        title="Bandeiras 1–7 (Ctrl+1..7)"
                      >
                        <Flag
                          className="w-4 h-4"
                          style={{
                            color: currentCard.flags > 0 ? getFlagCol(currentCard.flags) : 'currentColor',
                          }}
                        />
                      </button>
                      {flagMenuOpen && (
                        <div className="oni-modal-card absolute right-0 top-10 z-50 w-48 p-1.5 text-xs space-y-0.5">
                          {([0, 1, 2, 3, 4, 5, 6, 7] as CardFlag[]).map((fl) => (
                            <button
                              key={fl}
                              type="button"
                              onClick={() => {
                                void onCardAction(currentCard, { flags: fl });
                                setFlagMenuOpen(false);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                            >
                              <span
                                className="w-3.5 text-center text-[11px]"
                                style={{ color: fl === 0 ? 'var(--fg-subtle)' : getFlagCol(fl) }}
                              >
                                {fl === 0 ? '○' : getFlagSym(fl)}
                              </span>
                              <span className="truncate">
                                {fl === 0
                                  ? 'Sem Bandeira (Ctrl+0)'
                                  : revStyle?.flagLabels?.[fl] || `Bandeira ${fl}`}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }
                if (actKey === 'voice') {
                  return (
                    <button
                      key="voice"
                      type="button"
                      onClick={() => void toggleOwnVoiceCheck()}
                      className={`w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer ${
                        voiceRecording ? 'text-red-400 animate-pulse' : ''
                      }`}
                      title="Gravar / Comparar Própria Voz (V)"
                    >
                      <Mic className="w-4 h-4" />
                    </button>
                  );
                }
                if (actKey === 'hashi') {
                  return (
                    <button
                      key="hashi"
                      type="button"
                      onClick={() => setHashiOpen((v) => !v)}
                      className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer"
                      title="Nota rápida Hashi vinculada a este cartão"
                    >
                      <StickyNote className="w-4 h-4" />
                    </button>
                  );
                }
                if (actKey === 'pomodoro') {
                  return (
                    <button
                      key="pomodoro"
                      type="button"
                      onClick={() => {
                        if (onToggleGlobalPomodoro) {
                          onToggleGlobalPomodoro();
                        } else {
                          setPomodoroOpen((v) => !v);
                        }
                      }}
                      className="px-2.5 h-8 rounded-full flex items-center gap-1 text-xs font-semibold hover:bg-[var(--highlight-bg)] cursor-pointer"
                      title="Abrir Ilha Pomodoro Global"
                    >
                      <Timer className="w-3.5 h-3.5" />
                      {!onToggleGlobalPomodoro && (
                        <span className="tabular-nums">
                          {pomoMin}:{pomoSec}
                        </span>
                      )}
                    </button>
                  );
                }
                if (actKey === 'more') {
                  return (
                    <div key="more" className="relative">
                      <button
                        type="button"
                        onClick={() => setMoreMenuOpen((v) => !v)}
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer"
                        title="Mais ações do Anki"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                      {moreMenuOpen && (
                        <div className="oni-modal-card absolute right-0 top-10 z-50 w-56 p-1.5 text-xs space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onNoteAction(currentNote.id, { toggleMarked: true });
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2">
                              <Star className="w-3.5 h-3.5 text-amber-400" />
                              <span>{isMarked ? 'Desmarcar Nota' : 'Marcar Nota'}</span>
                            </span>
                            <kbd className="opacity-50">*</kbd>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onCardAction(currentCard, { buried: true });
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                          >
                            <span>Enterrar Cartão</span>
                            <kbd className="opacity-50">-</kbd>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onNoteAction(currentNote.id, { buried: true });
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                          >
                            <span>Enterrar Nota (Irmãos)</span>
                            <kbd className="opacity-50">=</kbd>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onCardAction(currentCard, { suspended: true });
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                          >
                            <span>Suspender Cartão</span>
                            <kbd className="opacity-50">@</kbd>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onNoteAction(currentNote.id, { suspended: true });
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                          >
                            <span>Suspender Nota</span>
                            <kbd className="opacity-50">!</kbd>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onCardAction(currentCard, { reset: true });
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                          >
                            <span>Esquecer / Zerar Cartão</span>
                          </button>
                          {voiceBlobUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                void new Audio(voiceBlobUrl).play();
                              }}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                            >
                              <span>▶ Ouvir Minha Gravação</span>
                            </button>
                          )}
                          <hr className="my-1 border-0 h-px" style={{ background: 'var(--surface-divider)' }} />
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void onDeleteNote(currentNote.id);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-red-400 hover:bg-red-500/15 cursor-pointer"
                          >
                            Excluir Nota
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              })}
            </div>
          </div>
          )}

          {/* Top Progress Gauge */}
          {(revStyle?.progressPosition || 'top') === 'top' && renderProgressGauge()}

          {/* Onigimon Reviewer Battle HUD + Focus Combo Badge */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hudMode !== 'off' && (
              <div className="onigiri-card px-3.5 py-1.5 rounded-full flex items-center gap-3 text-[11px]">
                <Swords className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-semibold">
                  {settings.gamification.companion.nickname} Nv.{settings.gamification.companion.level}
                </span>
                {hudMode === 'battle' && (
                  <>
                    <div className="w-24 h-2 rounded-full overflow-hidden bg-black/30">
                      <div
                        className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-300"
                        style={{ width: `${bossHpPct}%` }}
                      />
                    </div>
                    <span className="opacity-70 tabular-nums">
                      Boss #{bossesDefeated + 1} · {bossHpPct}% HP
                    </span>
                  </>
                )}
              </div>
            )}

            {settings.gamification.enabled &&
              settings.gamification.focusComboEnabled !== false &&
              comboStreak >= 3 && (
                <div className="px-3 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30 animate-pulse">
                  ⚡ Combo {comboStreak}x ·{' '}
                  {comboStreak >= 10 ? '1.5x XP' : comboStreak >= 6 ? '1.25x XP' : '1.1x XP'}
                </div>
              )}
          </div>

          {/* Pomodoro Popover */}
          {pomodoroOpen && (
            <div className="oni-modal-card p-3.5 flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setPomodoroRunning((r) => !r)}
                className="onigiri-btn-primary px-3 py-1.5 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                {pomodoroRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{pomodoroRunning ? 'Pausar' : 'Iniciar Foco'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPomodoroRunning(false);
                  setPomodoroSecondsLeft((settings.pomodoroWorkMinutes || 25) * 60);
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                title="Reiniciar Pomodoro"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quick Hashi Note Popover */}
          {hashiOpen && (
            <div className="oni-modal-card w-full max-w-md p-3.5 space-y-2 text-xs">
              <div className="oni-eyebrow">ANOTAÇÃO RÁPIDA HASHI</div>
              <textarea
                rows={2}
                value={hashiText}
                onChange={(e) => setHashiText(e.target.value)}
                placeholder="Escreva um mnemônico, regra ou exemplo..."
                className="oni-input w-full p-2.5 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setHashiOpen(false)}
                  className="px-3 py-1 rounded-lg opacity-75 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!hashiText.trim()) return;
                    await onQuickHashiNote(
                      `Nota: ${(currentNote.fields[0] || '').replace(/<[^>]*>/g, '').slice(0, 36)}`,
                      hashiText,
                      currentCard.id,
                      currentCard.deckId
                    );
                    setHashiText('');
                    setHashiOpen(false);
                    showNotification('📝 Nota salva no seu caderno Hashi!');
                  }}
                  className="onigiri-btn-primary px-3 py-1 rounded-lg cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Mochi / Leech / System Toast */}
        {toastMsg && (
          <div
            className={`fixed ${toastAnchorClass} z-50 oni-modal-card ${
              revStyle?.toastStyle === 'mini' ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2.5 text-xs'
            } font-semibold flex items-center gap-2.5 shadow-xl`}
            style={
              settings.gamification.mochiTextColor
                ? { color: settings.gamification.mochiTextColor }
                : undefined
            }
          >
            {revStyle?.toastStyle !== 'mini' && (
              <img
                src={resolveMediaUrl(
                  settings.gamification.mochiAvatarUrl || '/assets/onigiri/nook/motivated_mochi.webp'
                )}
                alt={settings.gamification.mochiName || 'Mochi'}
                className="w-7 h-7 object-contain rounded-full"
              />
            )}
            <div>
              {revStyle?.toastStyle !== 'mini' && settings.gamification.mochiName && (
                <div className="text-[10px] opacity-65 font-bold leading-none mb-0.5">
                  {settings.gamification.mochiName}
                </div>
              )}
              <span>{toastMsg}</span>
            </div>
          </div>
        )}

        {/* Main Flashcard Glass Stage */}
        <main className="flex-1 flex items-center justify-center py-2">
          <div
            onClick={() => {
              if (!revealed) {
                setRevealed(true);
                setElapsedCardSec(0);
              }
            }}
            className="onigiri-card w-full max-w-[760px] min-h-[340px] sm:min-h-[420px] rounded-[24px] p-5 sm:p-8 flex flex-col justify-between relative overflow-hidden transition-all duration-300 shadow-2xl"
            style={{
              ...(revStyle?.bgOpacityPct && revStyle.bgOpacityPct < 100
                ? { opacity: revStyle.bgOpacityPct / 100 }
                : {}),
              borderColor: effectiveRevealed
                ? 'color-mix(in srgb, var(--accent-color) 42%, var(--border-glass))'
                : 'var(--border-glass)',
              boxShadow: effectiveRevealed
                ? '0 24px 60px -18px rgba(0, 0, 0, 0.45), 0 0 0 1px color-mix(in srgb, var(--accent-color) 18%, transparent)'
                : '0 20px 50px -20px rgba(0, 0, 0, 0.38)',
            }}
          >
            {/* Subtle Accent Top Hairline */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[2px] pointer-events-none transition-opacity duration-300"
              style={{
                background:
                  'linear-gradient(90deg, transparent 5%, var(--accent-color) 50%, transparent 95%)',
                opacity: effectiveRevealed ? 0.85 : 0.35,
              }}
            />

            {/* Clean Card Header Strip */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--surface-divider)] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0"
                  style={
                    effectiveRevealed
                      ? {
                          background: 'color-mix(in srgb, var(--accent-color) 20%, transparent)',
                          color: 'var(--accent-color)',
                        }
                      : {
                          background: 'var(--surface-subtle)',
                          color: 'var(--fg-subtle)',
                        }
                  }
                >
                  {effectiveRevealed ? 'Verso' : 'Frente'}
                </span>
                {currentDeck && (
                  <span className="text-[11px] font-medium truncate opacity-55">
                    {currentDeck.name.split('::').pop() || currentDeck.name}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {currentCard.flags > 0 && (
                  <div
                    className="px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white"
                    style={{ background: getFlagCol(currentCard.flags) }}
                  >
                    {getFlagSym(currentCard.flags)}{' '}
                    {revStyle?.flagLabels?.[currentCard.flags as Exclude<CardFlag, 0>]?.split(' ')[0] ||
                      `Flag ${currentCard.flags}`}
                  </div>
                )}
                {!effectiveRevealed && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] opacity-45 select-none">
                    Clique ou <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[9.5px]">Espaço</kbd>
                  </span>
                )}
              </div>
            </div>

            {/* Centered Card Body */}
            <div className="flex-1 w-full flex flex-col items-center justify-center py-6 px-2 sm:px-6">
              <ShadowCardCanvas
                html={effectiveRevealed ? rendered.answerHtml : rendered.questionHtml}
                css={rendered.css}
                cardScalePct={settings.typography?.cardFontScalePct || 100}
                isDark={isDarkTheme}
                preserveOriginalCss={Boolean(revStyle?.preserveOriginalCardCss)}
                hideInlineAudioButtons={activeSideAudioFiles.length > 0}
                onPlayAudioSrc={playSingleAudioUrl}
                typingInput={typingInput}
                onTypingChange={setTypingInput}
                expectedTyping={rendered.typingExpectedAnswer}
                revealed={effectiveRevealed}
              />
            </div>

            {/* Sleek Integrated In-Card Audio Player Bar (Anchored cleanly below text!) */}
            {activeSideAudioFiles.length > 0 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-2 pt-3 border-t border-[var(--surface-divider)] flex items-center justify-center shrink-0"
              >
                <div
                  className="w-full max-w-[440px] px-3.5 py-2 rounded-full border flex items-center gap-3 shadow-md"
                  style={{
                    background: 'var(--surface-subtle)',
                    borderColor: isAudioPlaying
                      ? 'color-mix(in srgb, var(--accent-color) 50%, var(--border))'
                      : 'var(--border-glass)',
                  }}
                >
                  {/* Speed Toggle Pill */}
                  <button
                    type="button"
                    onClick={() => {
                      const idx = PC_SPEED_STEPS.findIndex((s) => Math.abs(s - audioSpeed) < 0.02);
                      const next = PC_SPEED_STEPS[(idx + 1) % PC_SPEED_STEPS.length];
                      setAudioSpeed(next);
                      if (activeAudioRef.current) activeAudioRef.current.playbackRate = next;
                    }}
                    className="px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums border hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer shrink-0"
                    style={{
                      borderColor: 'var(--border)',
                      color: 'var(--fg)',
                    }}
                    title="Velocidade do áudio"
                  >
                    {audioSpeed.toFixed(audioSpeed === 1 ? 1 : 2)}x
                  </button>

                  {/* Animated Waveform (Click to Play/Pause) */}
                  <div
                    className="flex-1 flex items-center justify-center gap-[3px] h-7 cursor-pointer px-1"
                    onClick={() => {
                      if (isAudioPlaying) {
                        stopActiveAudio();
                      } else {
                        const target =
                          activeSideAudioFiles[activeAudioClipIdx] || activeSideAudioFiles[0];
                        if (target) playSingleAudioUrl(resolveMediaUrl(target));
                      }
                    }}
                    title="Tocar / Pausar áudio (R)"
                  >
                    {PC_WAVEFORM_HEIGHTS.map((h, i) => (
                      <span
                        key={i}
                        className={`oni-wave-bar w-[2.5px] rounded-full ${
                          isAudioPlaying ? 'is-playing' : ''
                        }`}
                        style={{
                          height: `${Math.max(4, Math.round((h / 100) * 24))}px`,
                          background: isAudioPlaying
                            ? 'var(--accent-color)'
                            : 'var(--fg-subtle)',
                          opacity: isAudioPlaying ? 0.95 : 0.55,
                          animationDelay: `${(i % 7) * 85}ms`,
                        }}
                      />
                    ))}
                  </div>

                  {/* Multi-clip switcher (if card has 2+ audios on this side) */}
                  {activeSideAudioFiles.length > 1 && (
                    <div className="flex items-center gap-1 shrink-0">
                      {activeSideAudioFiles.slice(0, 4).map((clip, idx) => (
                        <button
                          key={`${clip}-${idx}`}
                          type="button"
                          onClick={() => {
                            setActiveAudioClipIdx(idx);
                            playSingleAudioUrl(resolveMediaUrl(clip));
                          }}
                          className="w-6 h-6 rounded-full text-[10px] font-bold transition-colors cursor-pointer"
                          style={
                            activeAudioClipIdx === idx
                              ? {
                                  background: 'color-mix(in srgb, var(--accent-color) 25%, transparent)',
                                  color: 'var(--accent-color)',
                                }
                              : {
                                  background: 'var(--surface-input)',
                                  color: 'var(--fg-subtle)',
                                }
                          }
                          title={`Áudio ${idx + 1}`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Crisp Play / Pause Circular Button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (isAudioPlaying) {
                        stopActiveAudio();
                      } else {
                        const target =
                          activeSideAudioFiles[activeAudioClipIdx] || activeSideAudioFiles[0];
                        if (target) playSingleAudioUrl(resolveMediaUrl(target));
                      }
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center shadow-md transition-transform active:scale-90 hover:brightness-110 cursor-pointer shrink-0"
                    style={{
                      background: 'var(--accent-color)',
                      color: 'var(--accent-fg)',
                    }}
                    title={isAudioPlaying ? 'Pausar áudio' : 'Reproduzir áudio (R)'}
                    aria-label={isAudioPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
                  >
                    {isAudioPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Authentic Onigiri Bottom Bar (hidden in Zen Mode unless hovered!) */}
        <footer
          className={`pb-safe pt-1 flex flex-col items-center gap-2 transition-opacity ${
            immersion?.zenMode ? 'opacity-10 hover:opacity-100' : ''
          }`}
        >
          {revStyle?.progressPosition === 'bottom' && renderProgressGauge()}

          <div
            className={`w-full flex items-center gap-2 ${
              revStyle?.bottomBarBgStyle && revStyle.bottomBarBgStyle !== 'transparent'
                ? 'p-2.5 rounded-2xl border'
                : ''
            }`}
            style={{
              maxWidth: `${barMaxWidth}px`,
              background:
                revStyle?.bottomBarBgStyle === 'glass_island'
                  ? 'var(--sidebar-glass)'
                  : revStyle?.bottomBarBgStyle === 'solid' ||
                      revStyle?.bottomBarBgStyle === 'sync_overview'
                    ? 'var(--surface-glass)'
                    : revStyle?.bottomBarBgStyle === 'custom'
                      ? revStyle.bottomBarCustomBg || '#1c1f2e'
                      : undefined,
              borderColor:
                revStyle?.bottomBarBgStyle && revStyle.bottomBarBgStyle !== 'transparent'
                  ? 'var(--border-glass)'
                  : undefined,
            }}
          >
            {showTimerPill && revStyle?.timerPosition === 'left' && (
              <span className="onigiri-card px-2.5 py-2 text-[11px] font-mono tabular-nums opacity-80 shrink-0">
                {elapsedCardSec}s
              </span>
            )}

            <div className="flex-1">
              {!revealed ? (
                <button
                  type="button"
                  onClick={() => {
                    setRevealed(true);
                    setElapsedCardSec(0);
                  }}
                  style={{
                    height: `${btnHeight}px`,
                    borderRadius: `${btnRadius}px`,
                    background: revStyle?.showAnswerColor || undefined,
                    color: revStyle?.showAnswerColor
                      ? readableTextOn(revStyle.showAnswerColor)
                      : undefined,
                  }}
                  className="onigiri-card w-full px-5 flex items-center justify-between gap-4 hover:border-[var(--accent-color)] transition-colors cursor-pointer"
                >
                  <span className="text-sm font-semibold">{langPack.showAnswer}</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`oni-count-pill onigiri-pill-new ${
                        currentCard.state === 0 ? 'ring-2 ring-white/50' : ''
                      }`}
                    >
                      {queueCounts.newCount}
                    </span>
                    <span
                      className={`oni-count-pill onigiri-pill-learn ${
                        currentCard.state === 1 || currentCard.state === 3
                          ? 'ring-2 ring-white/50'
                          : ''
                      }`}
                    >
                      {queueCounts.learnCount}
                    </span>
                    <span
                      className={`oni-count-pill onigiri-pill-review ${
                        currentCard.state === 2 ? 'ring-2 ring-white/50' : ''
                      }`}
                    >
                      {queueCounts.reviewCount}
                    </span>
                  </div>
                </button>
              ) : (
                <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
                  {([1, 2, 3, 4] as ReviewRating[]).map((r) => {
                    const info = previews[r];
                    const pastel = ONIGIRI_PASTEL_BUTTONS[r];
                    const accentHex =
                      r === 1
                        ? revStyle?.customButtonColors?.again || '#f87171'
                        : r === 2
                          ? revStyle?.customButtonColors?.hard || '#fbbf24'
                          : r === 3
                            ? revStyle?.customButtonColors?.good || '#4ade80'
                            : revStyle?.customButtonColors?.easy || '#38bdf8';

                    const isGlass = btnStyleMode === 'glass';
                    const bgFill =
                      btnStyleMode === 'solid' || btnStyleMode === 'custom'
                        ? accentHex
                        : btnStyleMode === 'pastel'
                          ? pastel.bg
                          : btnStyleMode === 'dark_outline'
                            ? '#1b2434'
                            : 'var(--surface-glass)';
                    const fgColor =
                      btnStyleMode === 'solid' || btnStyleMode === 'custom'
                        ? readableTextOn(accentHex)
                        : btnStyleMode === 'pastel'
                          ? pastel.fg
                          : accentHex;
                    const borderCol =
                      btnStyleMode === 'pastel' ? pastel.border : accentHex;

                    const showInterval =
                      intervalMode === 'fixed' ||
                      intervalMode === 'inverted' ||
                      (intervalMode === 'hover' && hoveredBtn === r);

                    return (
                      <button
                        key={r}
                        type="button"
                        onMouseEnter={() => setHoveredBtn(r)}
                        onMouseLeave={() => setHoveredBtn(null)}
                        onClick={() => void handleGrade(r)}
                        style={{
                          height: `${btnHeight}px`,
                          borderRadius: `${btnRadius}px`,
                          background: bgFill,
                          color: fgColor,
                          border: `${btnBorderPx}px solid ${borderCol}`,
                          backdropFilter: isGlass ? 'blur(var(--surface-blur))' : undefined,
                        }}
                        className="px-2 flex flex-col items-center justify-center gap-0.5 shadow-md hover:brightness-105 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer select-none"
                      >
                        {intervalMode !== 'off' &&
                          intervalMode !== 'inverted' &&
                          intervalMode !== 'inside' && (
                            <span
                              className={`text-[10.5px] font-semibold tabular-nums leading-none transition-opacity opacity-75 text-slate-300 ${
                                showInterval ? 'opacity-80' : 'opacity-0 h-0 overflow-hidden'
                              }`}
                              style={{
                                color:
                                  btnStyleMode === 'pastel' ||
                                  btnStyleMode === 'solid' ||
                                  btnStyleMode === 'custom'
                                    ? 'currentColor'
                                    : '#cbd5e1',
                              }}
                            >
                              {info.intervalText}
                            </span>
                          )}
                        <span className="font-bold text-[11.5px] sm:text-[13.5px] leading-tight">
                          {info.label}
                          {intervalMode === 'inside' ? ` · ${info.intervalText}` : ''}
                        </span>
                        {intervalMode === 'inverted' && (
                          <span className="text-[10px] font-semibold opacity-80 tabular-nums leading-none">
                            {info.intervalText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {showTimerPill && revStyle?.timerPosition === 'right' && (
              <span className="onigiri-card px-2.5 py-2 text-[11px] font-mono tabular-nums opacity-80 shrink-0">
                {elapsedCardSec}s
              </span>
            )}
          </div>
        </footer>
      </div>

      {/* Focus Dango Anti-Sabotage PIN Prompt */}
      {dangoPinPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="oni-modal-card max-w-sm w-full p-6 text-center space-y-4 text-xs">
            <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold">Focus Dango Ativo! 🍡</h3>
            <p className="opacity-80">
              Você definiu o compromisso de revisar pelo menos{' '}
              <b>{settings.gamification.focusDangoMinCards || 20} cartões</b>
              {(settings.gamification.focusDangoMinMinutes || 0) > 0 && (
                <>
                  {' '}
                  e estudar por <b>{settings.gamification.focusDangoMinMinutes} min</b>
                </>
              )}{' '}
              antes de sair (revisados: <b>{sessionReviewed}</b>). Digite seu PIN para desbloquear a
              saída antecipada:
            </p>
            <input
              type="password"
              value={dangoPinInput}
              onChange={(e) => setDangoPinInput(e.target.value)}
              placeholder="PIN Focus Dango"
              className="oni-input w-full px-3 py-2 text-center font-mono"
            />
            <div className="flex gap-2 justify-center">
              <button
                type="button"
                onClick={() => {
                  setDangoPinPrompt(false);
                  setDangoPinInput('');
                }}
                className="onigiri-btn-primary px-4 py-2 rounded-xl cursor-pointer"
              >
                Continuar Estudando
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dangoPinInput === (settings.gamification.focusDangoPin || '1234')) {
                    setDangoPinPrompt(false);
                    onExit();
                  } else {
                    showNotification('PIN incorreto! Continue firme nas revisões 🍡');
                  }
                }}
                className="px-4 py-2 rounded-xl border opacity-75 hover:opacity-100 cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Desbloquear Saída
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
