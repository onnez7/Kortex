import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Flag,
  Info,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  computeTypingDiffSegments,
  createDefaultMobileSettings,
  getLanguagePack,
  previewCardRatings,
  renderCardContent,
  type Card,
  type CardFlag,
  type Deck,
  type DeckConfig,
  type MobileAppSettings,
  type MobileSwipeAction,
  type Note,
  type Notetype,
  type ReviewRating,
  type UserSettings,
} from '@kortex/shared';
import { getMediaBaseUrl } from '../lib/apiClient.js';
import { setKeepAwake, syncNativeStatusBar, triggerHaptic } from '../lib/nativeBridge.js';
import {
  hydrateContainerOfflineMedia,
  resolveOfflineAwareMediaUrl,
} from '../lib/offlineMediaCache.js';
import { extractSafePlainText, sanitizeCardHtml } from '../lib/sanitizeHtml.js';
import { PomodoroInlinePill } from './GlobalPomodoroIsland.js';
import { MobileSettingsView } from './MobileSettingsView.js';

interface MobileReviewerProps {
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
  isDark: boolean;
  onExit: () => void;
  onAnswer: (
    card: Card,
    rating: ReviewRating,
    durationMs: number,
    comboMultiplier?: number
  ) => Promise<{ becameLeech?: boolean; leechSuspended?: boolean }>;
  onUndoLast: () => Promise<void>;
  canUndo: boolean;
  onCardAction: (
    card: Card,
    action: { flags?: CardFlag; suspended?: boolean; buried?: boolean; reset?: boolean }
  ) => Promise<void>;
  onOpenCardInfo: (card: Card) => void;
  onEditNote: (note: Note) => void;
  onUpdateSettings: (next: UserSettings) => void;
  onSwitchToClassicReviewer: () => void;
}

const SPEED_STEPS = [0.75, 0.85, 1.0, 1.15, 1.25];
const WAVEFORM_HEIGHTS = [
  16, 16, 16, 16, 36, 70, 32, 84, 30, 100, 88, 66, 34, 86, 68, 82, 46, 16, 16, 16, 16,
];

function stripAudioButtonsForMobileCard(html: string): string {
  // Remove inline audio buttons since MobileReviewer renders the dedicated waveform player bar
  return html
    .replace(/<button[^>]*class="[^"]*(?:kortex|omusubi)-audio-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<button[^>]*class="[^"]*(?:kortex|omusubi)-tts-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .trim();
}

function extractPlainTextFromHtml(html: string): string {
  return extractSafePlainText(html);
}

function extractAudioFilesFromNote(note?: Note): { front: string[]; back: string[] } {
  if (!note) return { front: [], back: [] };
  const soundRe = /\[sound:([^\]]+)\]/gi;
  const entries: Array<[string, string]> = Array.isArray(note.fields)
    ? note.fields.map((v, i) => [String(i), String(v ?? '')])
    : Object.entries(note.fields || {}).map(([k, v]) => [k, String(v ?? '')]);
  const front: string[] = [];
  const back: string[] = [];

  entries.forEach(([key, val], idx) => {
    if (!val) return;
    let m: RegExpExecArray | null;
    soundRe.lastIndex = 0;
    while ((m = soundRe.exec(val)) !== null) {
      const f = m[1].trim();
      if (!f) continue;
      if (idx === 0 || (!/^\d+$/.test(key) && /front|frente|audio|sound|sentence|expression/i.test(key))) {
        front.push(f);
      } else {
        back.push(f);
      }
    }
  });
  return { front, back };
}

/**
 * Custom expressive faces matching the user's reference Mobile Reviewer design:
 * 4 = Fácil (wide happy grin), 3 = Bom (gentle smile), 2 = Difícil (flat neutral), 1 = Não lembro (unsure tilted eyes)
 */
const RatingFaceSvg: React.FC<{ rating: ReviewRating }> = ({ rating }) => {
  return (
    <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none">
      <rect x="4" y="5" width="28" height="26" rx="8" fill="#ffffff" />
      {rating === 4 && (
        <>
          <circle cx="13" cy="14" r="2.1" fill="currentColor" />
          <circle cx="23" cy="14" r="2.1" fill="currentColor" />
          <path
            d="M11 19.5C11 23.2 14.1 25.5 18 25.5C21.9 25.5 25 23.2 25 19.5H11Z"
            fill="currentColor"
          />
        </>
      )}
      {rating === 3 && (
        <>
          <circle cx="13" cy="14.5" r="2" fill="currentColor" />
          <circle cx="23" cy="14.5" r="2" fill="currentColor" />
          <path
            d="M12.5 20.5C13.8 23.2 15.8 24.4 18 24.4C20.2 24.4 22.2 23.2 23.5 20.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </>
      )}
      {rating === 2 && (
        <>
          <circle cx="13" cy="15" r="2" fill="currentColor" />
          <circle cx="23" cy="15" r="2" fill="currentColor" />
          <path
            d="M13.5 22H22.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </>
      )}
      {rating === 1 && (
        <>
          <circle cx="13.5" cy="14" r="2" fill="currentColor" />
          <circle cx="23" cy="16" r="2" fill="currentColor" />
          <path
            d="M14 23C15.5 21.8 17.5 21.5 19.5 22"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
};

export const MobileReviewer: React.FC<MobileReviewerProps> = ({
  queue,
  queueCounts,
  activeDeckConfig,
  decks,
  notes,
  notetypes,
  settings,
  isDark,
  onExit,
  onAnswer,
  onUndoLast,
  canUndo,
  onCardAction,
  onOpenCardInfo,
  onEditNote,
  onUpdateSettings,
  onSwitchToClassicReviewer,
}) => {
  const mobile: MobileAppSettings = useMemo(
    () => ({ ...createDefaultMobileSettings(), ...(settings.mobileSettings || {}) }),
    [settings.mobileSettings]
  );

  const langPack = useMemo(() => getLanguagePack(settings.language), [settings.language]);

  const currentCard = queue[0] || null;
  const currentNote = useMemo(
    () => (currentCard ? notes.find((n) => n.id === currentCard.noteId) : undefined),
    [currentCard, notes]
  );
  const currentNotetype = useMemo(
    () => (currentNote ? notetypes.find((nt) => nt.id === currentNote.notetypeId) : undefined),
    [currentNote, notetypes]
  );
  const currentDeck = useMemo(
    () => (currentCard ? decks.find((d) => d.id === currentCard.deckId) : undefined),
    [currentCard, decks]
  );

  const [sessionInitialTotal] = useState(() => Math.max(queue.length, 1));
  const [sessionDoneCount, setSessionDoneCount] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [quickToast, setQuickToast] = useState<string | null>(null);
  const [typingInput, setTypingInput] = useState('');
  const [ioMasksHidden, setIoMasksHidden] = useState(false);

  // Audio player state
  const [audioSpeed, setAudioSpeed] = useState<number>(mobile.defaultAudioSpeed || 1.0);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioRevokeRef = useRef<(() => void) | null>(null);
  const audioRequestSeqRef = useRef(0);
  const cardBodyContainerRef = useRef<HTMLDivElement | null>(null);

  // Timing & gesture state
  const cardShownAtRef = useRef<number>(Date.now());
  const lastTapAtRef = useRef<number>(0);
  const pointerStartRef = useRef<{ x: number; y: number; id: number; time: number } | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [flyOutDir, setFlyOutDir] = useState<'left' | 'right' | 'up' | 'down' | null>(null);

  useEffect(() => {
    setAudioSpeed(mobile.defaultAudioSpeed || 1.0);
  }, [mobile.defaultAudioSpeed]);

  // Keep screen awake & immersive status bar during study
  useEffect(() => {
    if (mobile.keepScreenAwake) {
      void setKeepAwake(true);
    }
    const bgColor = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#171822';
    void syncNativeStatusBar(bgColor, isDark, mobile.immersiveStudyMode);
    return () => {
      void setKeepAwake(false);
      void syncNativeStatusBar(bgColor, isDark, false);
    };
  }, [mobile.keepScreenAwake, mobile.immersiveStudyMode, isDark]);

  const showToast = useCallback((msg: string) => {
    setQuickToast(msg);
    window.setTimeout(() => {
      setQuickToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const stopAudio = useCallback(() => {
    audioRequestSeqRef.current += 1;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (audioRevokeRef.current) {
      audioRevokeRef.current();
      audioRevokeRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingAudio(false);
  }, []);

  useEffect(() => {
    return () => stopAudio();
  }, [stopAudio]);

  // Reset card state when moving to the next card OR re-studying the same card after clicking "Again"
  const cardIdentityKey = currentCard
    ? `${currentCard.id}:${currentCard.reps}:${currentCard.updatedAt}`
    : 'empty';
  useEffect(() => {
    setRevealed(false);
    setFlyOutDir(null);
    setDragOffset({ x: 0, y: 0 });
    setTypingInput('');
    setIoMasksHidden(false);
    cardShownAtRef.current = Date.now();
    stopAudio();
  }, [cardIdentityKey, stopAudio]);

  const rendered = useMemo(() => {
    if (!currentCard || !currentNote || !currentNotetype) {
      return {
        frontHtml: '',
        backHtml: '',
        cleanBackOnlyHtml: '',
        audioFilesFront: [] as string[],
        audioFilesBack: [] as string[],
        typingExpectedAnswer: null as string | null,
      };
    }
    const res = renderCardContent({
      notetype: currentNotetype,
      fields: currentNote.fields,
      tags: currentNote.tags,
      deckName: currentDeck?.name || '',
      cardOrd: currentCard.ord,
      mediaBaseUrl: getMediaBaseUrl(),
    });
    const frontClean = sanitizeCardHtml(stripAudioButtonsForMobileCard(res.questionHtml));
    const fullBackClean = sanitizeCardHtml(stripAudioButtonsForMobileCard(res.answerHtml));

    // Many Anki back templates include {{FrontSide}}<hr id=answer>BackText.
    // Split on <hr id=answer> so we can show dimmed Front above + crisp Back below like the reference!
    let cleanBackOnlyHtml = fullBackClean;
    const hrMatch = /<hr[^>]*id=["']?answer["']?[^>]*>/i.exec(fullBackClean);
    if (hrMatch && hrMatch.index !== undefined) {
      cleanBackOnlyHtml = fullBackClean.slice(hrMatch.index + hrMatch[0].length).trim();
    } else if (frontClean && fullBackClean.startsWith(frontClean)) {
      cleanBackOnlyHtml = fullBackClean.slice(frontClean.length).trim();
    }

    return {
      frontHtml: frontClean,
      backHtml: fullBackClean,
      cleanBackOnlyHtml: cleanBackOnlyHtml || fullBackClean,
      audioFilesFront: res.audioFilesFront,
      audioFilesBack: res.audioFilesBack,
      typingExpectedAnswer: res.typingExpectedAnswer || null,
    };
  }, [currentCard, currentNote, currentNotetype, currentDeck?.name]);

  useEffect(() => {
    return hydrateContainerOfflineMedia(cardBodyContainerRef.current);
  }, [rendered.frontHtml, rendered.cleanBackOnlyHtml]);

  const audioFiles = useMemo(() => {
    const fallback = extractAudioFilesFromNote(currentNote);
    return {
      front: rendered.audioFilesFront.length > 0 ? rendered.audioFilesFront : fallback.front,
      back: rendered.audioFilesBack.length > 0 ? rendered.audioFilesBack : fallback.back,
    };
  }, [currentNote, rendered.audioFilesFront, rendered.audioFilesBack]);

  const playCardAudio = useCallback(
    async (side: 'front' | 'back', forcePlay = false) => {
      if (isPlayingAudio) {
        stopAudio();
        if (!forcePlay) return;
      }
      const candidates =
        side === 'back' && audioFiles.back.length > 0
          ? audioFiles.back
          : audioFiles.front.length > 0
            ? audioFiles.front
            : audioFiles.back;

      if (candidates.length > 0) {
        const reqSeq = ++audioRequestSeqRef.current;
        let pendingRevoke: (() => void) | null = null;
        try {
          const resolved = await resolveOfflineAwareMediaUrl(candidates[0]);
          if (reqSeq !== audioRequestSeqRef.current) {
            resolved.revoke?.();
            return;
          }
          if (audioRevokeRef.current) {
            audioRevokeRef.current();
            audioRevokeRef.current = null;
          }
          pendingRevoke = resolved.revoke || null;
          const audio = new Audio(resolved.url);
          audio.playbackRate = audioSpeed;
          audioElRef.current = audio;
          audioRevokeRef.current = pendingRevoke;
          setIsPlayingAudio(true);
          audio.onended = () => {
            setIsPlayingAudio(false);
          };
          audio.onerror = () => {
            setIsPlayingAudio(false);
          };
          await audio.play();
        } catch {
          setIsPlayingAudio(false);
          if (audioRevokeRef.current === pendingRevoke && pendingRevoke) {
            pendingRevoke();
            audioRevokeRef.current = null;
          } else {
            pendingRevoke?.();
          }
        }
        return;
      }

      // Fallback to Web Speech API TTS so every flashcard has working pronunciation audio!
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const text = extractPlainTextFromHtml(
          side === 'back' ? rendered.cleanBackOnlyHtml : rendered.frontHtml
        );
        if (!text) return;
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = audioSpeed;
        utter.onstart = () => setIsPlayingAudio(true);
        utter.onend = () => setIsPlayingAudio(false);
        utter.onerror = () => setIsPlayingAudio(false);
        setIsPlayingAudio(true);
        window.speechSynthesis.speak(utter);
      }
    },
    [audioFiles, audioSpeed, isPlayingAudio, rendered.cleanBackOnlyHtml, rendered.frontHtml, stopAudio]
  );

  // Auto-play audio on card display / flip when enabled
  useEffect(() => {
    if (!currentCard || !mobile.autoPlayAudio) return;
    const hasAudio =
      revealed
        ? audioFiles.back.length > 0
        : audioFiles.front.length > 0;
    if (!hasAudio) return;
    const timer = window.setTimeout(() => {
      void playCardAudio(revealed ? 'back' : 'front', true);
    }, 260);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardIdentityKey, revealed, mobile.autoPlayAudio]);

  const ratingPreviews = useMemo(() => {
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

  const submitRating = useCallback(
    async (rating: ReviewRating, dir?: 'left' | 'right' | 'up' | 'down') => {
      if (!currentCard || answering) return;
      if (!revealed) {
        // Never blindly grade before seeing the back: gently flip first
        void triggerHaptic('light', mobile.hapticsIntensity);
        setRevealed(true);
        return;
      }

      setAnswering(true);
      stopAudio();
      void triggerHaptic(
        rating === 1 ? 'warning' : rating === 4 ? 'success' : 'medium',
        mobile.hapticsIntensity
      );

      if (dir) {
        setFlyOutDir(dir);
        await new Promise((r) => window.setTimeout(r, 175));
      }

      try {
        const durationMs = Math.max(500, Math.min(60000, Date.now() - cardShownAtRef.current));
        const res = await onAnswer(currentCard, rating, durationMs, 1);
        setSessionDoneCount((c) => c + 1);
        if (res?.becameLeech) {
          showToast(
            res.leechSuspended
              ? 'Cartão marcado como sanguessuga e suspenso.'
              : 'Cartão marcado como sanguessuga (revisar nota).'
          );
        }
      } finally {
        setAnswering(false);
        setFlyOutDir(null);
      }
    },
    [answering, currentCard, mobile.hapticsIntensity, onAnswer, revealed, showToast, stopAudio]
  );

  const executeSwipeAction = useCallback(
    async (action: MobileSwipeAction, dir: 'left' | 'right' | 'up' | 'down') => {
      if (!currentCard || action === 'none') return;
      switch (action) {
        case 'flip':
          void triggerHaptic('light', mobile.hapticsIntensity);
          setRevealed((r) => !r);
          break;
        case 'again':
          await submitRating(1, dir);
          break;
        case 'hard':
          await submitRating(2, dir);
          break;
        case 'good':
          await submitRating(3, dir);
          break;
        case 'easy':
          await submitRating(4, dir);
          break;
        case 'play_audio':
          void triggerHaptic('light', mobile.hapticsIntensity);
          void playCardAudio(revealed ? 'back' : 'front');
          break;
        case 'undo':
          if (canUndo) {
            void triggerHaptic('medium', mobile.hapticsIntensity);
            await onUndoLast();
            showToast('Última revisão desfeita');
          }
          break;
        case 'bury':
          void triggerHaptic('medium', mobile.hapticsIntensity);
          await onCardAction(currentCard, { buried: true });
          showToast('Cartão enterrado até amanhã');
          break;
        case 'flag': {
          void triggerHaptic('light', mobile.hapticsIntensity);
          const nextFlag = (((currentCard.flags || 0) + 1) % 8) as CardFlag;
          await onCardAction(currentCard, { flags: nextFlag });
          showToast(nextFlag === 0 ? 'Bandeira removida' : `Bandeira ${nextFlag} aplicada`);
          break;
        }
      }
    },
    [
      canUndo,
      currentCard,
      mobile.hapticsIntensity,
      onCardAction,
      onUndoLast,
      playCardAudio,
      revealed,
      showToast,
      submitRating,
    ]
  );

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId, time: Date.now() };
    setIsDragging(true);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || mobile.inputMode === 'buttons_only') return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      setDragOffset({ x: dx, y: dy });
    }
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    setIsDragging(false);
    if (!start) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const SWIPE_THRESHOLD = 75;

    setDragOffset({ x: 0, y: 0 });

    if (mobile.inputMode !== 'buttons_only' && Math.max(absX, absY) >= SWIPE_THRESHOLD) {
      if (absX >= absY) {
        if (dx > 0) void executeSwipeAction(mobile.swipeRight, 'right');
        else void executeSwipeAction(mobile.swipeLeft, 'left');
      } else {
        if (dy < 0) void executeSwipeAction(mobile.swipeUp, 'up');
        else void executeSwipeAction(mobile.swipeDown, 'down');
      }
      return;
    }

    // Tap / Double-tap detection
    if (absX < 14 && absY < 14) {
      const now = Date.now();
      const isDoubleTap = now - lastTapAtRef.current < 280;
      lastTapAtRef.current = now;

      if (isDoubleTap && mobile.doubleTapAction !== 'none') {
        void executeSwipeAction(mobile.doubleTapAction, 'up');
        return;
      }

      // Optional Tap Zones when back is revealed
      if (mobile.tapZonesEnabled && revealed) {
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / Math.max(rect.width, 1);
        if (relX < 0.3) {
          void submitRating(1, 'left');
          return;
        }
        if (relX > 0.7) {
          void submitRating(3, 'right');
          return;
        }
        void submitRating(2, 'down');
        return;
      }

      if (mobile.tapCardAction === 'flip') {
        void triggerHaptic('light', mobile.hapticsIntensity);
        setRevealed((r) => !r);
      } else if (mobile.tapCardAction === 'play_audio') {
        void playCardAudio(revealed ? 'back' : 'front');
      }
    }
  };

  const activeSwipeHint = useMemo(() => {
    if (mobile.inputMode === 'buttons_only') return null;
    const absX = Math.abs(dragOffset.x);
    const absY = Math.abs(dragOffset.y);
    if (Math.max(absX, absY) < 32) return null;
    let action: MobileSwipeAction = 'none';
    if (absX >= absY) {
      action = dragOffset.x > 0 ? mobile.swipeRight : mobile.swipeLeft;
    } else {
      action = dragOffset.y < 0 ? mobile.swipeUp : mobile.swipeDown;
    }
    if (action === 'none') return null;
    const map: Record<MobileSwipeAction, { label: string; color: string }> = {
      none: { label: '', color: '' },
      flip: { label: 'Virar cartão', color: 'var(--accent-color)' },
      again: { label: 'Não lembro', color: '#ef4444' },
      hard: { label: 'Difícil', color: '#f59e0b' },
      good: { label: 'Bom', color: '#22c55e' },
      easy: { label: 'Fácil', color: '#38bdf8' },
      undo: { label: 'Desfazer', color: '#a855f7' },
      play_audio: { label: 'Tocar Áudio', color: 'var(--accent-color)' },
      bury: { label: 'Enterrar', color: '#64748b' },
      flag: { label: 'Bandeira', color: '#ec4899' },
    };
    return map[action];
  }, [dragOffset, mobile]);

  // Session progress calculation for segmented bar
  const totalSessionCards = Math.max(sessionDoneCount + queue.length, sessionInitialTotal, 1);
  const progressPct = Math.min(100, Math.round((sessionDoneCount / totalSessionCards) * 100));
  const visualSegments = Math.min(Math.max(totalSessionCards, 4), 10);
  const filledSegments = Math.round((progressPct / 100) * visualSegments);

  const deckShortTitle = useMemo(() => {
    if (!currentDeck) return 'Estudo';
    return currentDeck.name.split('::').pop() || currentDeck.name;
  }, [currentDeck]);

  // Rating button config honoring order & language
  const orderedRatings: Array<{
    rating: ReviewRating;
    label: string;
    pillColor: string;
  }> = useMemo(() => {
    const ptLabels: Record<ReviewRating, string> = {
      4: settings.language === 'en' ? 'Easy' : langPack.ratings[4] || 'Fácil',
      3: settings.language === 'en' ? 'Good' : langPack.ratings[3] || 'Bom',
      2: settings.language === 'en' ? 'Hard' : langPack.ratings[2] || 'Difícil',
      1:
        settings.language === 'pt-BR' || !settings.language
          ? 'Não lembro'
          : langPack.ratings[1] || 'Again',
    };
    const items: Array<{ rating: ReviewRating; label: string; pillColor: string }> = [
      { rating: 4, label: ptLabels[4], pillColor: '#38bdf8' },
      { rating: 3, label: ptLabels[3], pillColor: '#22c55e' },
      { rating: 2, label: ptLabels[2], pillColor: '#f59e0b' },
      { rating: 1, label: ptLabels[1], pillColor: '#ef4444' },
    ];
    return mobile.ratingButtonOrder === 'again_to_easy' ? [...items].reverse() : items;
  }, [langPack.ratings, mobile.ratingButtonOrder, settings.language]);

  const cycleAudioSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = SPEED_STEPS.findIndex((s) => Math.abs(s - audioSpeed) < 0.02);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    setAudioSpeed(next);
    if (audioElRef.current) audioElRef.current.playbackRate = next;
    void triggerHaptic('light', mobile.hapticsIntensity);
  };

  // Surface colors tuned for both light & dark themes (inspired by user's reference contrast flip!)
  const frontCardBg = isDark ? 'var(--surface-glass)' : '#ffffff';
  const frontCardText = isDark ? 'var(--fg)' : 'var(--accent-color)';
  const backCardBg = isDark
    ? 'color-mix(in srgb, var(--accent-color) 24%, #181a2c)'
    : 'color-mix(in srgb, var(--accent-color) 32%, #2b236c)';
  const backCardFg = '#ffffff';
  const foldEarFrontColor = isDark
    ? 'color-mix(in srgb, var(--accent-color) 52%, #1d1f33)'
    : backCardBg;
  const foldEarBackColor = isDark ? '#e6eaf6' : '#ffffff';

  const renderAudioPlayerBar = (side: 'front' | 'back') => {
    const isBack = side === 'back';
    return (
      <div
        className="flex items-center justify-between gap-3 pt-4 mt-auto shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={cycleAudioSpeed}
          className="px-3.5 py-1.5 rounded-full text-xs font-bold tabular-nums border transition-transform active:scale-95 cursor-pointer"
          style={{
            borderColor: isBack
              ? 'rgba(255,255,255,0.34)'
              : 'color-mix(in srgb, var(--accent-color) 42%, var(--border))',
            color: isBack ? '#ffffff' : 'var(--fg)',
            background: isBack ? 'rgba(255,255,255,0.08)' : 'transparent',
          }}
          title="Alterar velocidade do áudio"
        >
          {audioSpeed.toFixed(audioSpeed === 1 ? 1 : 2)}x
        </button>

        {/* Animated Waveform */}
        <button
          type="button"
          className="flex-1 flex items-center justify-center gap-[3px] h-9 px-2 cursor-pointer"
          onClick={() => void playCardAudio(side)}
          aria-label="Tocar áudio"
        >
          {WAVEFORM_HEIGHTS.map((h, i) => (
            <span
              key={i}
              className={`oni-wave-bar w-[2.5px] rounded-full ${
                isPlayingAudio ? 'is-playing' : ''
              }`}
              style={{
                height: `${Math.max(4, Math.round((h / 100) * 32))}px`,
                background: isBack ? 'rgba(255,255,255,0.68)' : 'var(--fg-subtle)',
                opacity: isPlayingAudio ? 0.95 : 0.65,
                animationDelay: `${(i % 7) * 90}ms`,
              }}
            />
          ))}
        </button>

        <button
          type="button"
          onClick={() => void playCardAudio(side)}
          className="w-11 h-11 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-90 cursor-pointer shrink-0"
          style={{
            background: 'var(--accent-color)',
            color: 'var(--accent-fg)',
          }}
          aria-label={isPlayingAudio ? 'Pausar áudio' : 'Tocar áudio'}
        >
          {isPlayingAudio ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 fill-current ml-0.5" />
          )}
        </button>
      </div>
    );
  };

  // Session finished screen
  if (!currentCard || !currentNote || !currentNotetype) {
    return (
      <div
        className="oni-mobile-reviewer min-h-[100dvh] w-full flex flex-col items-center justify-center p-6 text-center gap-5"
        style={{ background: 'var(--bg)', color: 'var(--fg)' }}
      >
        <div
          className="w-20 h-20 rounded-full flex items-center justify-center shadow-xl"
          style={{
            background: 'color-mix(in srgb, var(--accent-color) 18%, transparent)',
            color: 'var(--accent-color)',
          }}
        >
          <CheckCircle2 className="w-11 h-11" />
        </div>
        <div className="space-y-1.5 max-w-xs">
          <h2 className="text-xl font-bold">Sessão concluída!</h2>
          <p className="text-sm opacity-75 leading-relaxed">
            Você revisou <b>{sessionDoneCount}</b> cartões nesta sessão.
            {queueCounts.buriedCount > 0 && ` (${queueCounts.buriedCount} enterrados para amanhã)`}
          </p>
        </div>
        <div className="flex flex-col w-full max-w-xs gap-2.5 pt-2">
          <button
            type="button"
            onClick={onExit}
            className="onigiri-btn-primary w-full py-3.5 rounded-2xl text-sm font-bold cursor-pointer"
          >
            Voltar aos Baralhos
          </button>
          {canUndo && (
            <button
              type="button"
              onClick={() => void onUndoLast()}
              className="w-full py-3 rounded-2xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              <Undo2 className="w-4 h-4" />
              <span>Desfazer última revisão</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const cardTransform = (() => {
    if (flyOutDir === 'right') return 'translate3d(135%, -10px, 0) rotate(14deg)';
    if (flyOutDir === 'left') return 'translate3d(-135%, -10px, 0) rotate(-14deg)';
    if (flyOutDir === 'up') return 'translate3d(0, -135%, 0)';
    if (flyOutDir === 'down') return 'translate3d(0, 135%, 0)';
    if (dragOffset.x !== 0 || dragOffset.y !== 0) {
      const rot = Math.max(-14, Math.min(14, dragOffset.x * 0.045));
      return `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${rot}deg)`;
    }
    return 'translate3d(0, 0, 0)';
  })();

  return (
    <div
      className="oni-mobile-reviewer h-[100dvh] w-full flex flex-col max-w-lg mx-auto px-4 select-none overflow-hidden"
      style={{ background: 'var(--bg)', color: 'var(--fg)' }}
    >
      {/* TOP BAR: X | Deck Title | Mobile Settings Sliders */}
      <header className="flex items-center justify-between gap-2 pt-3 pb-2 shrink-0">
        <button
          type="button"
          onClick={onExit}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/10 active:scale-90 transition-transform cursor-pointer"
          style={{ color: 'var(--accent-color)' }}
          aria-label="Sair do estudo"
        >
          <X className="w-6 h-6" />
        </button>

        <div className="min-w-0 text-center flex-1 px-2">
          <h1
            className="text-base font-bold truncate tracking-tight"
            style={{ color: 'var(--accent-color)' }}
          >
            {deckShortTitle}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setSettingsDrawerOpen(true)}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/10 active:scale-90 transition-transform cursor-pointer"
          style={{ color: 'var(--accent-color)' }}
          aria-label="Configurações do Celular"
        >
          <SlidersHorizontal className="w-5 h-5" />
        </button>
      </header>

      {/* SEGMENTED PROGRESS BAR: 33% | [--- --- --- ---] | 4/9 */}
      <div className="flex items-center gap-2.5 pb-3 shrink-0">
        <span className="text-[11.5px] font-semibold tabular-nums opacity-65 w-9">
          {progressPct}%
        </span>
        <div className="flex-1 flex items-center gap-1">
          {Array.from({ length: visualSegments }).map((_, idx) => {
            const filled = idx < filledSegments || (sessionDoneCount > 0 && idx === 0);
            return (
              <div
                key={idx}
                className="h-1.5 flex-1 rounded-full transition-colors duration-300"
                style={{
                  background: filled
                    ? 'var(--accent-color)'
                    : 'color-mix(in srgb, var(--fg) 14%, transparent)',
                }}
              />
            );
          })}
        </div>
        <span className="text-[11.5px] font-semibold tabular-nums opacity-65 text-right min-w-[34px]">
          {Math.min(sessionDoneCount + 1, totalSessionCards)}/{totalSessionCards}
        </span>
      </div>

      {/* FLASHCARD STAGE (Swipe + 3D Fold Card) */}
      <div className="flex-1 min-h-0 py-1 relative flex items-center justify-center">
        {/* Live Swipe Action Pill */}
        {activeSwipeHint && (
          <div
            className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full text-xs font-bold shadow-xl text-white pointer-events-none"
            style={{ background: activeSwipeHint.color }}
          >
            {activeSwipeHint.label}
          </div>
        )}

        {/* Quick Floating Toast */}
        {quickToast && (
          <div
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full text-xs font-semibold shadow-xl pointer-events-none"
            style={{ background: 'var(--fg)', color: 'var(--bg)' }}
          >
            {quickToast}
          </div>
        )}

        <div
          className="oni-mobile-scene w-full h-full max-h-[600px]"
          style={{
            transform: cardTransform,
            transition: isDragging
              ? 'none'
              : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          onPointerDown={handleCardPointerDown}
          onPointerMove={handleCardPointerMove}
          onPointerUp={handleCardPointerUp}
          onPointerCancel={() => {
            pointerStartRef.current = null;
            setIsDragging(false);
            setDragOffset({ x: 0, y: 0 });
          }}
        >
          <div
            ref={cardBodyContainerRef}
            className={`oni-mobile-flip-inner ${
              revealed && mobile.cardFlipStyle === '3d_fold_card' ? 'is-flipped' : ''
            }`}
          >
            {/* ================= FRONT FACE ================= */}
            <div
              className="oni-mobile-face flex flex-col p-6 shadow-xl border"
              style={{
                background: frontCardBg,
                borderColor: isDark ? 'var(--border-glass)' : 'rgba(15, 23, 42, 0.08)',
                display:
                  mobile.cardFlipStyle === 'flat_card' && revealed ? 'none' : 'flex',
              }}
            >
              {/* Folded Corner Top-Right ("Orelha") */}
              {mobile.cardFlipStyle === '3d_fold_card' && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 right-0 w-10 h-10 pointer-events-none"
                  style={{
                    background: `linear-gradient(225deg, var(--bg) 48%, ${foldEarFrontColor} 50%)`,
                    borderBottomLeftRadius: '10px',
                    boxShadow: '-3px 3px 8px rgba(0,0,0,0.12)',
                  }}
                />
              )}

              {/* Subtle Face Header */}
              <div className="flex items-center justify-between pr-8 shrink-0">
                <span className="text-[11px] font-semibold tracking-wide opacity-45">
                  Frente
                </span>
                <div className="flex items-center gap-1">
                  {currentCard.flags > 0 && (
                    <span className="text-xs px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-bold">
                      ⚑ {currentCard.flags}
                    </span>
                  )}
                </div>
              </div>

              {/* Card Front Body */}
              <div
                className="flex-1 overflow-y-auto flex flex-col justify-center py-4 leading-snug gap-3"
                style={{
                  fontSize: `${Math.round(24 * (mobile.cardFontScalePct / 100))}px`,
                  color: frontCardText,
                  fontWeight: 700,
                }}
              >
                <div
                  className="oni-mobile-card-html relative overflow-hidden isolate [contain:layout_style] break-words [&_img]:max-h-56 [&_img]:rounded-xl [&_img]:mx-auto [&_img]:my-2"
                  dangerouslySetInnerHTML={{ __html: rendered.frontHtml }}
                />
                {rendered.typingExpectedAnswer && (
                  <div
                    className="pt-2"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={typingInput}
                      onChange={(e) => setTypingInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setRevealed(true);
                        }
                      }}
                      placeholder="Digite sua resposta e aperte Enter..."
                      className="oni-input w-full px-3.5 py-2.5 text-sm font-medium"
                    />
                  </div>
                )}
              </div>

              {renderAudioPlayerBar('front')}
            </div>

            {/* ================= BACK FACE ================= */}
            <div
              className={`oni-mobile-face flex flex-col p-6 shadow-2xl ${
                mobile.cardFlipStyle === '3d_fold_card' ? 'oni-mobile-face-back' : ''
              }`}
              style={{
                background: backCardBg,
                color: backCardFg,
                display:
                  mobile.cardFlipStyle === 'flat_card' && !revealed ? 'none' : 'flex',
              }}
            >
              {/* Folded Corner Top-Left ("Orelha") */}
              {mobile.cardFlipStyle === '3d_fold_card' && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 left-0 w-10 h-10 pointer-events-none"
                  style={{
                    background: `linear-gradient(135deg, var(--bg) 48%, ${foldEarBackColor} 50%)`,
                    borderBottomRightRadius: '10px',
                    boxShadow: '3px 3px 10px rgba(0,0,0,0.22)',
                  }}
                />
              )}

              {/* Subtle Face Header */}
              <div className="flex items-center justify-end pl-10 shrink-0">
                <span className="text-[11px] font-semibold tracking-wide opacity-65">
                  Verso
                </span>
              </div>

              {/* Card Back Body: Dimmed Front above + Crisp Answer below */}
              <div
                className="flex-1 overflow-y-auto flex flex-col justify-center gap-4 py-4"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('.kortex-io-toggle-btn, .omusubi-io-toggle-btn')) {
                    e.stopPropagation();
                    setIoMasksHidden((h) => !h);
                  }
                }}
              >
                <div
                  className={`oni-mobile-card-html relative overflow-hidden isolate [contain:layout_style] ${ioMasksHidden ? 'io-masks-hidden' : ''} opacity-55 font-semibold leading-snug break-words [&_img]:max-h-36 [&_img]:rounded-xl`}
                  style={{
                    fontSize: `${Math.round(18 * (mobile.cardFontScalePct / 100))}px`,
                  }}
                  dangerouslySetInnerHTML={{ __html: rendered.frontHtml }}
                />
                {rendered.typingExpectedAnswer && typingInput.trim() && (
                  <div className="p-3 rounded-xl bg-black/25 text-base font-mono tracking-wide break-words">
                    {computeTypingDiffSegments(typingInput, rendered.typingExpectedAnswer).map(
                      (seg, idx) => (
                        <span
                          key={idx}
                          className={
                            seg.status === 'match'
                              ? 'text-emerald-300'
                              : seg.status === 'wrong'
                                ? 'bg-red-500/40 text-red-100 rounded px-0.5'
                                : 'bg-amber-500/35 text-amber-100 rounded px-0.5 underline'
                          }
                        >
                          {seg.char}
                        </span>
                      )
                    )}
                  </div>
                )}
                <div
                  className={`oni-mobile-card-html relative overflow-hidden isolate [contain:layout_style] ${ioMasksHidden ? 'io-masks-hidden' : ''} font-bold leading-snug break-words [&_img]:max-h-56 [&_img]:rounded-xl`}
                  style={{
                    fontSize: `${Math.round(24 * (mobile.cardFontScalePct / 100))}px`,
                  }}
                  dangerouslySetInnerHTML={{ __html: rendered.cleanBackOnlyHtml }}
                />
              </div>

              {renderAudioPlayerBar('back')}
            </div>
          </div>
        </div>
      </div>

      {/* BOTTOM ACTION CONTROLS */}
      <footer className="pt-2 pb-4 shrink-0 space-y-2">
        {/* Quick Micro Utility Strip (Undo / Flip / Inline Pomodoro / Edit / Info) */}
        <div className="flex items-center justify-between gap-2 px-1 text-[11px] opacity-80">
          <div className="flex items-center gap-1.5">
            {canUndo && (
              <button
                type="button"
                onClick={() => void onUndoLast()}
                className="px-2.5 py-1 rounded-full hover:bg-white/10 flex items-center gap-1 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Desfazer</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void triggerHaptic('light', mobile.hapticsIntensity);
                setRevealed((r) => !r);
              }}
              className="px-2.5 py-1 rounded-full hover:bg-white/10 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{revealed ? 'Ver Frente' : 'Virar'}</span>
            </button>
          </div>
          <PomodoroInlinePill />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const nextFlag = (((currentCard.flags || 0) + 1) % 8) as CardFlag;
                void onCardAction(currentCard, { flags: nextFlag });
                showToast(nextFlag === 0 ? 'Bandeira removida' : `Bandeira ${nextFlag}`);
              }}
              className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              title="Bandeira"
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onEditNote(currentNote)}
              className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              title="Editar nota"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenCardInfo(currentCard)}
              className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              title="Info FSRS"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 4 RATING BUTTONS (Always shown in buttons_and_gestures & buttons_only) */}
        {mobile.inputMode !== 'gestures_only' ? (
          <div
            className={`flex ${
              mobile.oneHandedMode === 'right'
                ? 'justify-end pl-10'
                : mobile.oneHandedMode === 'left'
                  ? 'justify-start pr-10'
                  : 'justify-center'
            }`}
          >
            {mobile.ratingButtonStyle === 'expressive_circles' ? (
              <div className="grid grid-cols-4 gap-2 w-full max-w-[390px]">
                {orderedRatings.map((item) => {
                  const ivl = ratingPreviews?.[item.rating]?.intervalText || '';
                  return (
                    <button
                      key={item.rating}
                      type="button"
                      disabled={answering}
                      onClick={() => void submitRating(item.rating)}
                      className={`flex flex-col items-center gap-1.5 transition-all active:scale-90 cursor-pointer ${
                        revealed ? 'opacity-100' : 'opacity-40'
                      }`}
                    >
                      <span
                        className="w-14 h-14 rounded-full flex items-center justify-center shadow-md transition-transform"
                        style={{
                          background: revealed
                            ? backCardBg
                            : 'color-mix(in srgb, var(--accent-color) 35%, transparent)',
                          color: revealed ? backCardBg : 'var(--accent-color)',
                        }}
                      >
                        <RatingFaceSvg rating={item.rating} />
                      </span>
                      <span className="text-[11.5px] font-semibold leading-tight text-center">
                        {item.label}
                      </span>
                      {mobile.showIntervalsOnMobileButtons && revealed && ivl && (
                        <span className="text-[10px] font-semibold opacity-60 -mt-1 tabular-nums">
                          {ivl}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-2 w-full">
                {orderedRatings.map((item) => {
                  const ivl = ratingPreviews?.[item.rating]?.intervalText || '';
                  return (
                    <button
                      key={item.rating}
                      type="button"
                      disabled={answering}
                      onClick={() => void submitRating(item.rating)}
                      className={`py-2.5 px-1.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 cursor-pointer ${
                        revealed ? 'opacity-100' : 'opacity-45'
                      }`}
                      style={{
                        borderColor: revealed
                          ? `color-mix(in srgb, ${item.pillColor} 55%, transparent)`
                          : 'var(--border)',
                        background: revealed
                          ? `color-mix(in srgb, ${item.pillColor} 15%, transparent)`
                          : 'var(--surface-glass)',
                      }}
                    >
                      <span className="text-xs font-bold leading-tight">{item.label}</span>
                      {mobile.showIntervalsOnMobileButtons && revealed && ivl && (
                        <span className="text-[10px] opacity-75 tabular-nums">{ivl}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div
            className="p-3 rounded-2xl text-center text-xs font-medium opacity-75 border flex items-center justify-center gap-2"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-glass)' }}
          >
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
            <span>
              {revealed
                ? 'Arraste o cartão (← Não lembro · ↑ Fácil · ↓ Difícil · → Bom)'
                : 'Toque no cartão para virar e ver o Verso'}
            </span>
          </div>
        )}
      </footer>

      {/* SLIDE-UP MOBILE SETTINGS DRAWER (Triggered from top-right Sliders icon) */}
      {settingsDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs"
          onClick={() => setSettingsDrawerOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[86dvh] rounded-t-[28px] border-t shadow-2xl flex flex-col overflow-hidden"
            style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between shrink-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="font-bold text-sm">Configurações Rápidas do Celular</div>
              <button
                type="button"
                onClick={() => setSettingsDrawerOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <MobileSettingsView
                settings={settings}
                notes={notes}
                compactDrawer
                onSave={onUpdateSettings}
                onToast={showToast}
                onSwitchToClassicReviewer={() => {
                  setSettingsDrawerOpen(false);
                  onSwitchToClassicReviewer();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
