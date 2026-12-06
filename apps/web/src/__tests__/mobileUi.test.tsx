import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultDeckConfig,
  createDefaultUserSettings,
  createStockNotetypes,
  type Card,
  type Deck,
  type Note,
  type StudyDashboardStats,
} from '@kortex/shared';
import { MobileExploreTab } from '../mobile/MobileExploreTab.js';
import { MobileHomeTab } from '../mobile/MobileHomeTab.js';
import { MobileQuickAddSheet } from '../mobile/MobileQuickAddSheet.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

function makeStats(): StudyDashboardStats {
  return {
    studiedToday: 5,
    timeTodayMs: 120_000,
    paceSecondsPerCard: 24,
    trueRetentionPct: 92,
    currentStreakDays: 3,
    longestStreakDays: 7,
    studiedThisWeek: 25,
    heatmap: [],
    maturityBreakdown: {
      newCards: 2,
      learningCards: 0,
      youngCards: 4,
      matureCards: 4,
    },
  };
}

describe('Kortex Dedicated Mobile UI Components', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it('MobileHomeTab collapses parent subdeck on the very first chevron tap', async () => {
    const now = Date.now();
    const decks: Deck[] = [
      {
        id: 'd-parent',
        name: 'Medicina',
        description: '',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        updatedAt: now,
        usn: 1,
      },
      {
        id: 'd-child',
        name: 'Medicina::Anatomia',
        description: '',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        updatedAt: now,
        usn: 1,
      },
    ];
    const cards: Card[] = [
      {
        id: 'c1',
        noteId: 'n1',
        deckId: 'd-child',
        ord: 0,
        state: 0,
        due: now,
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        lastReview: null,
        flags: 0,
        suspended: false,
        buried: false,
        updatedAt: now,
        usn: 1,
      },
    ];

    await act(async () => {
      root?.render(
        <MobileHomeTab
          decks={decks}
          cards={cards}
          revlogs={[]}
          deckConfigs={[createDefaultDeckConfig(now)]}
          settings={createDefaultUserSettings()}
          stats={makeStats()}
          isDark={true}
          isSyncing={false}
          isAuthenticated={false}
          dirtyCount={0}
          onToggleThemeMode={() => {}}
          onTriggerSync={() => {}}
          onOpenAuth={() => {}}
          onStartStudy={() => {}}
          onOpenDeckSheet={() => {}}
          onOpenCustomStudy={() => {}}
          onOpenCreateDeck={() => {}}
          onOpenApkgModal={() => {}}
        />
      );
    });

    expect(container.textContent).toContain('Anatomia');
    const collapseBtn = container.querySelector('button[aria-label="Recolher Medicina"]') as HTMLButtonElement | null;
    expect(collapseBtn).not.toBeNull();

    await act(async () => {
      collapseBtn?.click();
    });

    // Single click must immediately collapse subdeck instead of staying expanded
    expect(container.textContent).not.toContain('Anatomia');
    expect(container.querySelector('button[aria-label="Expandir Medicina"]')).not.toBeNull();
  });

  it('MobileQuickAddSheet validates Cloze syntax, escapes HTML newlines, and preserves selected deck on Save + New', async () => {
    const now = Date.now();
    const decks: Deck[] = [
      {
        id: 'd-one',
        name: 'Primeiro',
        description: '',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        updatedAt: now,
        usn: 1,
      },
      {
        id: 'd-two',
        name: 'Segundo',
        description: '',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        updatedAt: now,
        usn: 1,
      },
    ];
    const notetypes = createStockNotetypes(now);
    const onSaveNote = vi.fn<
      (payload: {
        deckId: string;
        notetypeId: string;
        fields: string[];
        tags: string[];
      }) => Promise<void>
    >(async () => {});
    const onToast = vi.fn();

    await act(async () => {
      root?.render(
        <MobileQuickAddSheet
          isOpen={true}
          decks={decks}
          notetypes={notetypes}
          initialDeckId="d-one"
          hapticsIntensity="off"
          onClose={() => {}}
          onSaveNote={onSaveNote}
          onOpenFullEditor={() => {}}
          onToast={onToast}
        />
      );
    });

    // Switch deck to Segundo and switch mode to Cloze
    const selectEl = container.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      setControlValue(selectEl, 'd-two');
    });
    const clozeTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cloze')
    ) as HTMLButtonElement;
    await act(async () => {
      clozeTabBtn.click();
    });

    const frontTextarea = container.querySelector('#kortex-quick-front') as HTMLTextAreaElement;
    await act(async () => {
      setControlValue(frontTextarea, 'Texto sem omissão alguma');
    });

    const saveAndNewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Salvar + Novo')
    ) as HTMLButtonElement;

    // Missing {{c1::...}} must fail validation cleanly
    await act(async () => {
      saveAndNewBtn.click();
    });
    expect(onSaveNote).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Adicione pelo menos uma omissão');

    // Valid cloze + dangerous HTML + newline -> must escape HTML, preserve <br>, and keep d-two selected
    await act(async () => {
      setControlValue(frontTextarea, 'A capital é {{c1::Tóquio}} <script>alert(1)</script>\nLinha 2');
    });
    await act(async () => {
      saveAndNewBtn.click();
    });

    expect(onSaveNote).toHaveBeenCalledTimes(1);
    const savedPayload = onSaveNote.mock.calls[0]?.[0];
    expect(savedPayload?.deckId).toBe('d-two');
    expect(savedPayload?.notetypeId).toBe('nt-cloze');
    expect(savedPayload?.fields[0]).toContain('&lt;script&gt;alert(1)&lt;/script&gt;<br>Linha 2');
    expect((container.querySelector('select') as HTMLSelectElement).value).toBe('d-two');
    expect((container.querySelector('#kortex-quick-front') as HTMLTextAreaElement).value).toBe('');
  });

  it('MobileExploreTab indexes HTML-stripped notes and filters results on search input', async () => {
    const now = Date.now();
    const decks: Deck[] = [
      {
        id: 'd-neuro',
        name: 'Neurociência',
        description: '',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        updatedAt: now,
        usn: 1,
      },
    ];
    const notes: Note[] = [
      {
        id: 'n-hippocampus',
        guid: 'g1',
        notetypeId: 'nt-basic',
        fields: ['<b>Hipocampo</b> &amp; Memória', 'Consolidação espacial', 'Nota extra sobre lobo temporal'],
        tags: ['neuro', 'lobe'],
        updatedAt: now,
        usn: 1,
      },
      {
        id: 'n-heart',
        guid: 'g2',
        notetypeId: 'nt-basic',
        fields: ['Valva Mitral', 'Bicúspide'],
        tags: ['cardio'],
        updatedAt: now,
        usn: 1,
      },
    ];
    const cards: Card[] = [
      {
        id: 'c1',
        noteId: 'n-hippocampus',
        deckId: 'd-neuro',
        ord: 0,
        state: 0,
        due: now,
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        lastReview: null,
        flags: 0,
        suspended: false,
        buried: false,
        updatedAt: now,
        usn: 1,
      },
      {
        id: 'c2',
        noteId: 'n-heart',
        deckId: 'd-neuro',
        ord: 0,
        state: 0,
        due: now,
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        lastReview: null,
        flags: 0,
        suspended: false,
        buried: false,
        updatedAt: now,
        usn: 1,
      },
    ];

    await act(async () => {
      root?.render(
        <MobileExploreTab
          decks={decks}
          cards={cards}
          notes={notes}
          hapticsIntensity="off"
          onEditNote={() => {}}
          onOpenCardInfo={() => {}}
          onOpenApkgModal={() => {}}
          onOpenCreateDeck={() => {}}
          onOpenQuickAdd={() => {}}
          onOpenSubView={() => {}}
        />
      );
    });

    const searchInput = container.querySelector('input[type="search"]') as HTMLInputElement;
    await act(async () => {
      setControlValue(searchInput, 'lobo temporal');
    });

    expect(container.textContent).toContain('Hipocampo & Memória');
    expect(container.textContent).not.toContain('Valva Mitral');
  });
});
