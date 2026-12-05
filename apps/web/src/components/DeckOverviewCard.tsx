import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, FolderOpen, Plus, Share2 } from 'lucide-react';
import {
  getLanguagePack,
  readableTextOn,
  type Card,
  type Deck,
  type DeckTreeNode,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../lib/apiClient.js';

export interface DeckOverviewStats {
  total: number;
  mature: number;
  young: number;
  unseen: number;
  buried: number;
  suspended: number;
  learned: number;
  learningPool: number;
  progressPercent: number;
  newPerDay: number;
  daysUntilIntroduced: number | null;
  estimatedFinishLabel: string | null;
  readyLearningNow: number;
  laterLearningToday: number;
  nextLearningDueMs: number | null;
}

const LEGACY_COUNT_DEFAULTS = new Set(['#38bdf8', '#fb7185', '#34d399']);

function collectSubtreeIds(node: DeckTreeNode, out: Set<string>): void {
  out.add(node.deck.id);
  for (const child of node.children) {
    collectSubtreeIds(child, out);
  }
}

function getEffectiveNewPerDay(deck: Deck): number {
  const todayStr = new Date().toISOString().slice(0, 10);
  if (deck.todayNewLimitOverride?.date === todayStr) {
    return Math.max(0, deck.todayNewLimitOverride.limit);
  }
  return Math.max(0, deck.newLimitPerDay ?? 25);
}

function formatFinishDatePtBr(days: number): string {
  const target = new Date();
  target.setDate(target.getDate() + days);
  const dd = String(target.getDate()).padStart(2, '0');
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const yyyy = target.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatDurationUntil(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(1, Math.round((targetMs - nowMs) / 1000));
  if (diffSec < 60) return `${diffSec} seg`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
}

export function computeDeckOverviewStats(node: DeckTreeNode, cards: Card[]): DeckOverviewStats {
  const subtreeIds = new Set<string>();
  collectSubtreeIds(node, subtreeIds);

  const nowMs = Date.now();
  const learnAheadMs = nowMs + 20 * 60_000;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const endOfTodayMs = endOfToday.getTime();

  let total = 0;
  let buried = 0;
  let suspended = 0;
  let unseen = 0;
  let mature = 0;
  let young = 0;
  let readyLearningNow = 0;
  let laterLearningToday = 0;
  let nextLearningDueMs: number | null = null;

  for (const c of cards) {
    if (c.deleted || !subtreeIds.has(c.deckId)) continue;
    total++;
    if (c.buried) {
      buried++;
      continue;
    }
    if (c.suspended) {
      suspended++;
      continue;
    }

    if (c.state === 0) {
      unseen++;
    } else if (c.state === 2 && (c.scheduledDays >= 21 || c.stability >= 21)) {
      mature++;
    } else {
      young++;
    }

    if (c.state === 1 || c.state === 3) {
      if (c.due <= learnAheadMs) {
        readyLearningNow++;
      } else if (c.due <= endOfTodayMs) {
        laterLearningToday++;
        if (nextLearningDueMs === null || c.due < nextLearningDueMs) {
          nextLearningDueMs = c.due;
        }
      }
    }
  }

  const learned = mature + young;
  const learningPool = Math.max(0, total - buried - suspended);
  const progressPercent =
    learningPool > 0 ? Math.max(0, Math.min(100, Math.round((learned / learningPool) * 100))) : 0;

  const newPerDay = getEffectiveNewPerDay(node.deck);
  const daysUntilIntroduced =
    unseen > 0 && newPerDay > 0 ? Math.ceil(unseen / newPerDay) : null;
  const estimatedFinishLabel =
    daysUntilIntroduced !== null
      ? `≈ ${daysUntilIntroduced} ${daysUntilIntroduced === 1 ? 'dia' : 'dias'} · ${formatFinishDatePtBr(daysUntilIntroduced)}`
      : null;

  return {
    total,
    mature,
    young,
    unseen,
    buried,
    suspended,
    learned,
    learningPool,
    progressPercent,
    newPerDay,
    daysUntilIntroduced,
    estimatedFinishLabel,
    readyLearningNow,
    laterLearningToday,
    nextLearningDueMs,
  };
}

function resolvePillStyle(customColor?: string): React.CSSProperties | undefined {
  const trimmed = customColor?.trim().toLowerCase() || '';
  if (!trimmed || LEGACY_COUNT_DEFAULTS.has(trimmed)) {
    return undefined;
  }
  return {
    background: customColor,
    color: readableTextOn(customColor!),
  };
}

export interface DeckOverviewCardProps {
  node: DeckTreeNode;
  cards: Card[];
  settings: UserSettings;
  onBack: () => void;
  onSelectDeck: (deckId: string) => void;
  onStartStudy: (deckId: string) => void;
  onOpenDeckOptions: (deck: Deck) => void;
  onOpenShareDeck: (deck: Deck) => void;
  onOpenCustomStudy: (deck: Deck) => void;
  onUpdateDeckDescription: (deck: Deck, description: string) => Promise<void>;
  onRebuildFilteredDeck: (deck: Deck) => Promise<void>;
  onEmptyFilteredDeck: (deckId: string) => Promise<void>;
  onUnburyDeck: (deckId: string) => Promise<void>;
  onOpenAddCard: (deckId: string) => void;
  onFilterInBrowser: (query: string) => void;
}

export const DeckOverviewCard: React.FC<DeckOverviewCardProps> = ({
  node,
  cards,
  settings,
  onBack,
  onSelectDeck,
  onStartStudy,
  onOpenDeckOptions,
  onOpenShareDeck,
  onOpenCustomStudy,
  onUpdateDeckDescription,
  onRebuildFilteredDeck,
  onEmptyFilteredDeck,
  onUnburyDeck,
  onOpenAddCard,
  onFilterInBrowser,
}) => {
  const d = node.deck;
  const c = node.counts;
  const ov = settings.overviewStyle;
  const langPack = getLanguagePack(settings.language);
  const langOv = langPack.ui.overview;
  const dueTotal = c.newCount + c.learningCount + c.reviewCount;

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [revealOpen, setRevealOpen] = useState(false);
  const [descEditorOpen, setDescEditorOpen] = useState(false);
  const [descDraft, setDescDraft] = useState(d.description || '');
  const [savingDesc, setSavingDesc] = useState(false);

  useEffect(() => {
    setDescEditorOpen(false);
    setDescDraft(d.description || '');
  }, [d.id, d.description]);

  const overviewStats = useMemo(() => computeDeckOverviewStats(node, cards), [node, cards]);

  const designVariant = ov?.designVariant || 'classic_island';
  const isMinimal = designVariant === 'minimal';
  const isDashedBtn = Boolean(ov?.studyButtonDashed) || ov?.studyButtonStyle === 'dashed';
  const colClass =
    designVariant === 'minimal'
      ? 'oni-ov-column is-minimal'
      : designVariant === 'hero_card'
        ? 'oni-ov-column is-hero'
        : 'oni-ov-column';

  const customOvBg: React.CSSProperties | undefined =
    ov && !ov.syncBackgroundWithMenu
      ? ov.backgroundMode === 'image' && ov.customBackground
        ? {
            backgroundImage: `url("${resolveMediaUrl(ov.customBackground)}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }
        : ov.customBgColor
          ? { background: ov.customBgColor }
          : undefined
      : undefined;

  const boxVars = {
    '--ov-box-radius': `${ov?.boxRadiusPx ?? 22}px`,
    '--ov-box-border': `${ov?.boxBorderPx ?? 1}px`,
    '--ov-box-blur': `${ov?.boxBlurPx ?? 16}px`,
    opacity: isMinimal ? 1 : (ov?.boxOpacityPct ?? 100) / 100,
  } as React.CSSProperties;

  const studyBtnStyle: React.CSSProperties = {
    borderRadius: `${ov?.studyButtonRadiusPx ?? 9999}px`,
    border: isDashedBtn
      ? `${ov?.studyButtonBorderPx ?? 2}px dashed var(--accent-color)`
      : 'none',
    background: isDashedBtn ? 'transparent' : 'var(--accent-color)',
    color: isDashedBtn ? 'var(--fg)' : 'var(--accent-fg)',
    opacity: (ov?.studyButtonOpacityPct ?? 100) / 100,
    boxShadow:
      !isDashedBtn && ov?.studyButtonStyle === 'glow'
        ? '0 10px 28px color-mix(in srgb, var(--accent-color) 28%, transparent)'
        : undefined,
  };

  const actionBtnStyle: React.CSSProperties | undefined = ov?.actionButtonsColor
    ? { color: ov.actionButtonsColor }
    : undefined;

  const progressFillWidth =
    overviewStats.learned > 0 && overviewStats.progressPercent === 0
      ? '6px'
      : `${overviewStats.progressPercent}%`;

  const readyCount = overviewStats.readyLearningNow;
  const laterCount = overviewStats.laterLearningToday;
  const showLearningNotice =
    ov?.showScheduledLaterNotice !== false && (readyCount > 0 || laterCount > 0);

  const renderLearningNotice = () => {
    if (!showLearningNotice) return null;

    if (readyCount > 0 && laterCount === 0) {
      return (
        <button
          type="button"
          onClick={() => onFilterInBrowser(`deck:"${d.name}" is:learn`)}
          className="oni-ov-learning-btn"
        >
          <span className="oni-ov-learning-highlight">
            {readyCount}{' '}
            {readyCount === 1 ? 'cartão de aprendizado' : 'cartões de aprendizado'}
          </span>{' '}
          {readyCount === 1
            ? 'está pronto agora. Não há cartões de aprendizado adicionais para mais tarde hoje.'
            : 'estão prontos agora. Não há cartões de aprendizado adicionais para mais tarde hoje.'}
        </button>
      );
    }

    if (readyCount > 0 && laterCount > 0) {
      return (
        <button
          type="button"
          onClick={() => onFilterInBrowser(`deck:"${d.name}" is:learn`)}
          className="oni-ov-learning-btn"
        >
          <span className="oni-ov-learning-highlight">
            {readyCount}{' '}
            {readyCount === 1 ? 'cartão de aprendizado' : 'cartões de aprendizado'}
          </span>{' '}
          {readyCount === 1 ? 'está pronto agora' : 'estão prontos agora'} e há{' '}
          {laterCount}{' '}
          {laterCount === 1 ? 'adicional agendado' : 'adicionais agendados'} para mais
          tarde hoje
          {overviewStats.nextLearningDueMs
            ? ` (próximo em ${formatDurationUntil(overviewStats.nextLearningDueMs, Date.now())}).`
            : '.'}
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => onFilterInBrowser(`deck:"${d.name}" is:learn`)}
        className="oni-ov-learning-btn"
      >
        O próximo cartão de aprendizado estará pronto em{' '}
        <span className="oni-ov-learning-highlight">
          {overviewStats.nextLearningDueMs
            ? formatDurationUntil(overviewStats.nextLearningDueMs, Date.now())
            : 'breve'}
        </span>
        . Há {laterCount}{' '}
        {laterCount === 1 ? 'cartão de aprendizado restante' : 'cartões de aprendizado restantes'}{' '}
        para mais tarde hoje.
      </button>
    );
  };

  const handleSaveDescription = async () => {
    setSavingDesc(true);
    try {
      await onUpdateDeckDescription(d, descDraft.trim());
      setDescEditorOpen(false);
    } finally {
      setSavingDesc(false);
    }
  };

  return (
    <div className="oni-ov-shell pb-24 md:pb-8" style={customOvBg}>
      <div className={colClass}>
        <div className="oni-ov-back-row">
          <button type="button" onClick={onBack} className="oni-ov-back-btn">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{langOv.backToMain}</span>
          </button>
        </div>

        <h1 className="oni-ov-title">
          {d.icon && d.icon.trim() !== '' &&
            (d.icon.startsWith('/') || d.icon.startsWith('http') || d.icon.startsWith('data:') ? (
              <img
                src={resolveMediaUrl(d.icon)}
                alt=""
                className="w-7 h-7 rounded-lg object-cover shrink-0"
              />
            ) : (
              <span className="text-xl leading-none select-none">{d.icon}</span>
            ))}
          <span>{node.shortName}</span>
        </h1>

        {d.isFiltered && (
          <div className="text-center mb-3">
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] bg-sky-500/20 text-sky-300 font-semibold">
              Baralho Filtrado ({d.filteredConfig?.searchQuery})
            </span>
          </div>
        )}

        {ov?.showDescription !== false && d.description && !descEditorOpen && (
          <p className="text-xs opacity-75 text-center mb-3.5 leading-relaxed whitespace-pre-line">
            {d.description}
          </p>
        )}

        <div
          className={`oni-ov-stats-card${isMinimal ? ' is-minimal' : ''}`}
          style={boxVars}
        >
          {dueTotal === 0 ? (
            <div className="oni-ov-congrats">
              <CheckCircle2
                className="w-7 h-7 mx-auto mb-2"
                style={{ color: 'var(--accent-color)' }}
              />
              <p className="text-sm font-semibold">
                {ov?.congratsMessage || langOv.congratsDefault}
              </p>
              {ov?.showScheduledLaterNotice !== false && overviewStats.buried > 0 && (
                <p className="text-xs opacity-70 mt-1.5">
                  {overviewStats.buried} {langOv.buried.toLowerCase()}
                </p>
              )}
            </div>
          ) : (
            <div>
              <div className="oni-ov-stat-row">
                <span>{langOv.newLabel}</span>
                <span
                  className="oni-ov-bubble is-new"
                  style={resolvePillStyle(ov?.countColors?.new)}
                >
                  {c.newCount}
                </span>
              </div>
              <div className="oni-ov-stat-row">
                <span>{langOv.learningLabel}</span>
                <span
                  className="oni-ov-bubble is-learn"
                  style={resolvePillStyle(ov?.countColors?.learn)}
                >
                  {c.learningCount}
                </span>
              </div>
              <div className="oni-ov-stat-row is-last">
                <span>{langOv.reviewLabel}</span>
                <span
                  className="oni-ov-bubble is-review"
                  style={resolvePillStyle(ov?.countColors?.review)}
                >
                  {c.reviewCount}
                </span>
              </div>
            </div>
          )}

          <div className="oni-ov-progress">
            <div className="oni-ov-progress-head">
              <span>{langOv.deckProgress}</span>
              <span className="oni-ov-progress-pct">{overviewStats.progressPercent}%</span>
            </div>
            <div
              className="oni-ov-progress-track"
              role="progressbar"
              aria-valuenow={overviewStats.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="oni-ov-progress-fill"
                style={{
                  width: progressFillWidth,
                  minWidth:
                    overviewStats.learned > 0 && overviewStats.progressPercent > 0
                      ? '6px'
                      : undefined,
                }}
              />
            </div>
            <div className="oni-ov-progress-meta">
              <span>
                {overviewStats.learned} / {overviewStats.learningPool} {langOv.learnedOf}
              </span>
              {overviewStats.estimatedFinishLabel && (
                <span
                  title={`Baseado em ${overviewStats.newPerDay} novos cartões/dia`}
                >
                  {overviewStats.estimatedFinishLabel}
                </span>
              )}
            </div>
          </div>

          <details
            className="oni-ov-details"
            open={detailsOpen}
            onToggle={(e) => setDetailsOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className="oni-ov-details-summary-wrap">
              <span className="oni-ov-details-summary">
                <span className="oni-ov-details-caret" aria-hidden="true">
                  ▶
                </span>
                <span>{langOv.deckDetails}</span>
              </span>
            </summary>
            <div className="oni-ov-details-grid">
              <div className="oni-ov-details-cell">
                <span className="oni-ov-details-label">{langOv.mature}</span>
                <span className="oni-ov-details-value">{overviewStats.mature}</span>
              </div>
              <div className="oni-ov-details-cell">
                <span className="oni-ov-details-label">{langOv.young}</span>
                <span className="oni-ov-details-value">{overviewStats.young}</span>
              </div>
              <div className="oni-ov-details-cell">
                <span className="oni-ov-details-label">{langOv.unseen}</span>
                <span className="oni-ov-details-value">{overviewStats.unseen}</span>
              </div>
              <div className="oni-ov-details-cell">
                <span className="oni-ov-details-label">{langOv.buried}</span>
                <span className="oni-ov-details-value">{overviewStats.buried}</span>
              </div>
              <div className="oni-ov-details-cell">
                <span className="oni-ov-details-label">{langOv.suspended}</span>
                <span className="oni-ov-details-value">{overviewStats.suspended}</span>
              </div>
              <div className="oni-ov-details-cell">
                <span className="oni-ov-details-label">{langOv.total}</span>
                <span className="oni-ov-details-value">{overviewStats.total}</span>
              </div>
            </div>
          </details>

          {renderLearningNotice()}
        </div>

        {dueTotal > 0 && (
          <button
            type="button"
            id="study"
            onClick={() => onStartStudy(d.id)}
            className={`oni-ov-study-btn${ov?.studyButtonPulse ? ' animate-pulse' : ''}`}
            style={studyBtnStyle}
          >
            <span>{settings.studyNowLabel || langPack.studyNow}</span>
          </button>
        )}

        <div className="oni-ov-actions-stack">
          <div className="oni-ov-actions-row">
            <button
              type="button"
              onClick={() => onOpenDeckOptions(d)}
              className="oni-ov-action-btn"
              style={actionBtnStyle}
            >
              <span>{langOv.options}</span>
            </button>

            {d.isFiltered ? (
              <>
                <button
                  type="button"
                  onClick={() => void onRebuildFilteredDeck(d)}
                  className="oni-ov-action-btn"
                  style={actionBtnStyle}
                >
                  <span>{langOv.rebuild}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onEmptyFilteredDeck(d.id)}
                  className="oni-ov-action-btn"
                  style={actionBtnStyle}
                >
                  <span>{langOv.empty}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenCustomStudy(d)}
                  className="oni-ov-action-btn"
                  style={actionBtnStyle}
                >
                  <span>{langOv.customStudy}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDescEditorOpen((prev) => !prev)}
                  className="oni-ov-action-btn"
                  style={actionBtnStyle}
                >
                  <span>{langOv.description}</span>
                </button>
              </>
            )}
          </div>

          {descEditorOpen && (
            <div className="oni-ov-drawer-panel space-y-2.5">
              <div className="text-xs font-semibold opacity-80">Descrição do baralho</div>
              <textarea
                rows={3}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                placeholder="Adicione notas ou metas para este baralho..."
                className="oni-input w-full px-3 py-2 text-xs resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDescDraft(d.description || '');
                    setDescEditorOpen(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingDesc}
                  onClick={() => void handleSaveDescription()}
                  className="onigiri-btn-primary px-3.5 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-50"
                >
                  {savingDesc ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setRevealOpen((prev) => !prev)}
            className="oni-ov-reveal-btn"
            style={actionBtnStyle}
          >
            <span>{revealOpen ? langOv.clickHide : langOv.clickReveal}</span>
          </button>

          {revealOpen && (
            <div className="oni-ov-drawer-panel space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onOpenAddCard(d.id)}
                  className="flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{langOv.addCard}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onFilterInBrowser(`deck:"${d.name}"`)}
                  className="flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{langOv.browseCards}</span>
                </button>
                {!d.isFiltered && (
                  <button
                    type="button"
                    onClick={() => onOpenShareDeck(d)}
                    className="flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{langOv.shareLink}</span>
                  </button>
                )}
                {overviewStats.buried > 0 && (
                  <button
                    type="button"
                    onClick={() => void onUnburyDeck(d.id)}
                    className="w-full py-2 px-3 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    Desenterrar ({overviewStats.buried})
                  </button>
                )}
              </div>

              {node.children.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--surface-divider)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60">
                    Sub-baralhos ({node.children.length})
                  </div>
                  <div className="space-y-1">
                    {node.children.map((child) => (
                      <button
                        key={child.deck.id}
                        type="button"
                        onClick={() => onSelectDeck(child.deck.id)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--highlight-bg)] cursor-pointer text-left"
                      >
                        <span className="truncate font-medium">{child.shortName}</span>
                        <span className="flex items-center gap-1.5 shrink-0 tabular-nums opacity-85">
                          <span className="oni-count-pill onigiri-pill-new">{child.counts.newCount}</span>
                          <span className="oni-count-pill onigiri-pill-learn">{child.counts.learningCount}</span>
                          <span className="oni-count-pill onigiri-pill-review">{child.counts.reviewCount}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
