/** Viewport culling and DOM budgets for the HTML card layer. */
import type { SelectionRelation } from "./selection";

export const CARD_VIEWPORT_MARGIN = 160;
export const CARD_SOFT_LIMIT = 240;
export const CARD_HARD_LIMIT = 400;

export interface CardRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardViewport {
  width: number;
  height: number;
}

export interface CardTransform {
  x: number;
  y: number;
  k: number;
}

export interface CardBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface CardBudgetOptions {
  selection?: SelectionRelation | null;
  selectedId?: string;
  margin?: number;
  softLimit?: number;
  hardLimit?: number;
}

/** Convert screen-space padding into graph-space bounds. */
export function graphViewportBounds(
  transform: CardTransform,
  viewport: CardViewport,
  margin = 0,
): CardBounds {
  const k = Math.max(transform.k, 0.0001);
  return {
    x0: -transform.x / k - margin,
    y0: -transform.y / k - margin,
    x1: (viewport.width - transform.x) / k + margin,
    y1: (viewport.height - transform.y) / k + margin,
  };
}

export function cardIntersects(bounds: CardBounds, card: CardRect): boolean {
  return (
    card.x + card.width >= bounds.x0 &&
    card.x <= bounds.x1 &&
    card.y + card.height >= bounds.y0 &&
    card.y <= bounds.y1
  );
}

function cardRank(
  card: CardRect,
  selection: SelectionRelation | null | undefined,
  selectedId: string,
): number {
  if (card.id === selectedId || card.id === selection?.activeId) return 0;
  if (selection?.directNodes.has(card.id)) return 1;
  if (selection?.pathNodes.has(card.id)) return 2;
  return 3;
}

function viewportDistance(card: CardRect, bounds: CardBounds): number {
  const cardX = card.x + card.width / 2;
  const cardY = card.y + card.height / 2;
  const viewportX = (bounds.x0 + bounds.x1) / 2;
  const viewportY = (bounds.y0 + bounds.y1) / 2;
  return Math.hypot(cardX - viewportX, cardY - viewportY);
}

function takeBudget<T extends CardRect>(
  cards: T[],
  limit: number,
  bounds: CardBounds,
  selection: SelectionRelation | null | undefined,
  selectedId: string,
): T[] {
  if (cards.length <= limit) return cards;
  return [...cards]
    .sort((a, b) => {
      const rank = cardRank(a, selection, selectedId) - cardRank(b, selection, selectedId);
      if (rank !== 0) return rank;
      return viewportDistance(a, bounds) - viewportDistance(b, bounds);
    })
    .slice(0, limit);
}

/**
 * Keep cards in the strict viewport, add nearby prefetch cards, then enforce
 * the soft/hard DOM budget. Selection is kept ahead of unrelated context when
 * a cap has to drop cards.
 */
export function budgetCards<T extends CardRect>(
  cards: T[],
  transform: CardTransform,
  viewport: CardViewport,
  options: CardBudgetOptions = {},
): T[] {
  const margin = options.margin ?? CARD_VIEWPORT_MARGIN;
  const softLimit = options.softLimit ?? CARD_SOFT_LIMIT;
  const hardLimit = options.hardLimit ?? CARD_HARD_LIMIT;
  const visibleBounds = graphViewportBounds(transform, viewport);
  const prefetchBounds = graphViewportBounds(transform, viewport, margin);
  const visible: T[] = [];
  const visibleIds = new Set<string>();
  const prefetch: T[] = [];
  for (const card of cards) {
    if (cardIntersects(visibleBounds, card)) {
      visible.push(card);
      visibleIds.add(card.id);
    } else if (cardIntersects(prefetchBounds, card)) {
      prefetch.push(card);
    }
  }

  // Small local views have room for their surroundings. Dense views stay at
  // the hard ceiling and drop the far prefetch ring first.
  const limit = visible.length <= softLimit ? Math.min(softLimit, hardLimit) : Math.min(hardLimit, Math.max(visible.length, softLimit));
  return takeBudget([...visible, ...prefetch], limit, visibleBounds, options.selection, options.selectedId ?? "");
}

/** Number of cards inside the strict viewport; used to choose the LOD layer. */
export function visibleCardCount(
  cards: CardRect[],
  transform: CardTransform,
  viewport: CardViewport,
): number {
  const bounds = graphViewportBounds(transform, viewport);
  let count = 0;
  for (const card of cards) {
    if (cardIntersects(bounds, card)) count += 1;
  }
  return count;
}

/** One SVG path for all LOD cards; full rectangles are cheap at low zoom. */
export function lodNodePath(cards: CardRect[]): string {
  return cards
    .map((card) => `M${card.x},${card.y}h${card.width}v${card.height}h-${card.width}Z`)
    .join("");
}

function distanceToRect(point: { x: number; y: number }, card: CardRect): number {
  const dx = Math.max(card.x - point.x, 0, point.x - (card.x + card.width));
  const dy = Math.max(card.y - point.y, 0, point.y - (card.y + card.height));
  return Math.hypot(dx, dy);
}

/** Hit-test the compact node layer using graph coordinates. */
export function nearestNode<T extends CardRect>(
  cards: T[],
  point: { x: number; y: number },
  tolerance: number,
): T | null {
  let best: T | null = null;
  let bestDistance = tolerance;
  for (const card of cards) {
    const distance = distanceToRect(point, card);
    if (distance <= bestDistance) {
      best = card;
      bestDistance = distance;
    }
  }
  return best;
}
