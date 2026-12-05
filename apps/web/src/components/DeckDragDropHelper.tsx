import React from 'react';
import type { Deck, DeckTreeNode } from '@kortex/shared';

export interface DeckDropZone {
  targetDeckId: string; // '__root__' when hovering the root drop footer
  position: 'top' | 'bottom';
  targetParentName: string | null;
  indentDepth: number;
  isNesting: boolean;
  label: string;
}

export function getParentDeckName(fullName: string): string | null {
  const idx = fullName.lastIndexOf('::');
  return idx > 0 ? fullName.slice(0, idx) : null;
}

export function clampMenuPosition(
  clientX: number,
  clientY: number,
  menuWidth: number,
  menuHeight: number
): { left: number; top: number } {
  if (typeof window === 'undefined') return { left: clientX, top: clientY };
  const pad = 10;
  const maxLeft = Math.max(pad, window.innerWidth - menuWidth - pad);
  const maxTop = Math.max(pad, window.innerHeight - menuHeight - pad);
  return {
    left: Math.max(pad, Math.min(clientX, maxLeft)),
    top: Math.max(pad, Math.min(clientY, maxTop)),
  };
}

/**
 * Computes Todoist-style insertion target + visual indent depth while dragging a deck over another deck row.
 * - Top 26% of row -> horizontal line above at sibling level (same parent as targetNode)
 * - Middle band OR cursor pulled right -> indented line below showing child nesting inside targetNode
 * - Bottom 26% with cursor pulled left -> outdent to parent/root level (like Todoist screenshots)
 */
export function computeDeckDropZone(params: {
  draggedDeck: Deck;
  targetNode: DeckTreeNode;
  clientX: number;
  clientY: number;
  rect: DOMRect;
  indentStep: number;
  basePaddingPx?: number;
}): DeckDropZone | null {
  const { draggedDeck, targetNode, clientX, clientY, rect, indentStep } = params;
  const basePad = params.basePaddingPx ?? 10;

  if (draggedDeck.id === targetNode.deck.id) return null;
  if (targetNode.deck.name.startsWith(`${draggedDeck.name}::`)) return null;

  const relY = (clientY - rect.top) / Math.max(1, rect.height);
  const relX = clientX - rect.left;
  const nodeLeft = basePad + targetNode.depth * indentStep;
  const siblingParent = getParentDeckName(targetNode.deck.name);

  const isInvalidParent = (parentName: string | null): boolean => {
    if (!parentName) return false;
    return parentName === draggedDeck.name || parentName.startsWith(`${draggedDeck.name}::`);
  };

  // 1. Top edge -> insert at sibling level above target
  if (relY < 0.26) {
    if (isInvalidParent(siblingParent)) return null;
    const parentShort = siblingParent ? siblingParent.split('::').pop() : null;
    return {
      targetDeckId: targetNode.deck.id,
      position: 'top',
      targetParentName: siblingParent,
      indentDepth: targetNode.depth,
      isNesting: false,
      label: parentShort ? `Mesmo nível · ${parentShort}` : 'Nível raiz',
    };
  }

  // 2. Bottom edge -> check horizontal Todoist-style indentation (pull left = outdent/root, right = nest inside)
  if (relY > 0.74) {
    if (!targetNode.deck.isFiltered && relX > nodeLeft + 30) {
      const childParent = targetNode.deck.name;
      if (isInvalidParent(childParent)) return null;
      return {
        targetDeckId: targetNode.deck.id,
        position: 'bottom',
        targetParentName: childParent,
        indentDepth: targetNode.depth + 1,
        isNesting: true,
        label: `Dentro de ${targetNode.shortName}`,
      };
    }

    // Pull left on a nested deck -> outdent one level (or straight to root if far left)
    if (targetNode.depth > 0 && relX <= basePad + Math.max(0, targetNode.depth - 1) * indentStep + 20) {
      const pullToRoot = relX <= basePad + 14;
      const outdentParent = pullToRoot
        ? null
        : siblingParent
        ? getParentDeckName(siblingParent)
        : null;
      if (isInvalidParent(outdentParent)) return null;
      const outdentDepth = outdentParent ? outdentParent.split('::').length : 0;
      const parentShort = outdentParent ? outdentParent.split('::').pop() : null;
      return {
        targetDeckId: targetNode.deck.id,
        position: 'bottom',
        targetParentName: outdentParent,
        indentDepth: outdentDepth,
        isNesting: false,
        label: parentShort ? `Sair para · ${parentShort}` : 'Mover para a raiz',
      };
    }

    if (isInvalidParent(siblingParent)) return null;
    const parentShort = siblingParent ? siblingParent.split('::').pop() : null;
    return {
      targetDeckId: targetNode.deck.id,
      position: 'bottom',
      targetParentName: siblingParent,
      indentDepth: targetNode.depth,
      isNesting: false,
      label: parentShort ? `Mesmo nível · ${parentShort}` : 'Nível raiz',
    };
  }

  // 3. Middle band -> nest inside target deck (unless target is a filtered deck, or user pulled far left to outdent)
  if (targetNode.depth > 0 && relX <= basePad + 12) {
    return {
      targetDeckId: targetNode.deck.id,
      position: 'bottom',
      targetParentName: null,
      indentDepth: 0,
      isNesting: false,
      label: 'Mover para a raiz',
    };
  }

  if (!targetNode.deck.isFiltered) {
    const childParent = targetNode.deck.name;
    if (isInvalidParent(childParent)) return null;
    return {
      targetDeckId: targetNode.deck.id,
      position: 'bottom',
      targetParentName: childParent,
      indentDepth: targetNode.depth + 1,
      isNesting: true,
      label: `Dentro de ${targetNode.shortName}`,
    };
  }

  if (isInvalidParent(siblingParent)) return null;
  return {
    targetDeckId: targetNode.deck.id,
    position: 'bottom',
    targetParentName: siblingParent,
    indentDepth: targetNode.depth,
    isNesting: false,
    label: siblingParent ? `Mesmo nível · ${siblingParent.split('::').pop()}` : 'Nível raiz',
  };
}

interface TodoistDropLineProps {
  indentPx: number;
  position: 'top' | 'bottom';
  label?: string;
}

/**
 * Todoist-style horizontal insertion indicator:
 * hollow circle dot on the left + bright coral-red line spanning to the right edge + optional pill hint.
 */
export const TodoistDropLine: React.FC<TodoistDropLineProps> = ({
  indentPx,
  position,
  label,
}) => {
  return (
    <div
      className="pointer-events-none absolute right-2 z-30 flex items-center"
      style={{
        left: `${Math.max(4, indentPx)}px`,
        top: position === 'top' ? '-1px' : undefined,
        bottom: position === 'bottom' ? '-1px' : undefined,
        transform: position === 'top' ? 'translateY(-50%)' : 'translateY(50%)',
      }}
    >
      <span
        className="w-[9px] h-[9px] rounded-full shrink-0"
        style={{
          border: '2px solid var(--accent-color)',
          background: 'var(--bg, #1a1b26)',
          boxShadow: '0 0 0 1px color-mix(in srgb, var(--accent-color) 30%, transparent)',
        }}
      />
      <span
        className="h-[2px] flex-1 rounded-r-full"
        style={{
          background: 'var(--accent-color)',
          boxShadow: '0 0 6px color-mix(in srgb, var(--accent-color) 55%, transparent)',
        }}
      />
      {label && (
        <span
          className="ml-1.5 px-1.5 py-[1px] rounded text-[9.5px] font-semibold whitespace-nowrap shrink-0 shadow-sm"
          style={{
            background: 'var(--accent-color)',
            color: 'var(--accent-fg, #ffffff)',
          }}
        >
          {label}
        </span>
      )}
    </div>
  );
};
