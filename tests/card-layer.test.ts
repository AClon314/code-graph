import { describe, expect, test } from "bun:test";

import {
  CARD_HARD_LIMIT,
  CARD_SOFT_LIMIT,
  budgetCards,
  graphViewportBounds,
  lodNodePath,
  nearestNode,
  visibleCardCount,
  type CardRect,
} from "../src/lib/graph/card-layer";
import { selectionRelation } from "../src/lib/graph/selection";
import type { GraphViewData } from "../src/lib/graph/types";

function cards(count: number, width = 180, height = 64): CardRect[] {
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, index) => ({
    id: `n${index}`,
    x: (index % columns) * 240,
    y: Math.floor(index / columns) * 120,
    width,
    height,
  }));
}

const viewport = { width: 800, height: 600 };
const identity = { x: 0, y: 0, k: 1 };

describe("card layer budget", () => {
  test("maps a transformed screen viewport back to graph bounds", () => {
    const bounds = graphViewportBounds(
      { x: 100, y: 50, k: 2 },
      { width: 800, height: 600 },
      20,
    );
    expect(bounds).toEqual({ x0: -70, y0: -45, x1: 370, y1: 295 });
  });

  test("keeps visible cards and a nearby prefetch ring", () => {
    const all = cards(100);
    const result = budgetCards(all, identity, viewport);
    expect(result.length).toBeLessThanOrEqual(CARD_SOFT_LIMIT);
    expect(result.some((card) => card.id === "n0")).toBe(true);
    expect(result.some((card) => card.id === "n99")).toBe(false);
  });

  test("caps dense views at the hard ceiling", () => {
    const all = cards(900);
    const result = budgetCards(all, { x: 0, y: 0, k: 0.08 }, viewport);
    expect(result.length).toBe(CARD_HARD_LIMIT);
  });

  test("budgets toward the viewport centre when no selection exists", () => {
    const all = cards(900);
    const result = budgetCards(all, { x: 0, y: 0, k: 0.08 }, viewport);
    const ids = new Set(result.map((card) => card.id));
    expect(ids.has("n0")).toBe(false);
    expect(ids.size).toBe(CARD_HARD_LIMIT);
  });

  test("keeps selection ahead of unrelated cards under pressure", () => {
    const all = cards(900);
    const data: GraphViewData = {
      root: "n0",
      nodes: all.map((card) => ({
        id: card.id,
        name: card.id,
        label: "Function",
        qualifiedName: card.id,
      })),
      edges: [{ id: "e0", source: "n0", target: "n899", type: "CALLS" }],
      truncated: false,
    };
    const selection = selectionRelation(data, "n0");
    const result = budgetCards(all, { x: 0, y: 0, k: 0.08 }, viewport, {
      selection,
      selectedId: "n0",
    });
    expect(result[0]?.id).toBe("n0");
    expect(result.some((card) => card.id === "n899")).toBe(true);
    expect(result.length).toBe(CARD_HARD_LIMIT);
  });
});

describe("card LOD helpers", () => {
  test("builds one path for all low-detail cards", () => {
    const path = lodNodePath([
      { id: "a", x: 1, y: 2, width: 3, height: 4 },
      { id: "b", x: 5, y: 6, width: 7, height: 8 },
    ]);
    expect(path).toBe("M1,2h3v4h-3ZM5,6h7v8h-7Z");
  });

  test("counts only cards in the strict viewport", () => {
    const all = cards(100);
    expect(visibleCardCount(all, identity, viewport)).toBeGreaterThan(0);
    expect(visibleCardCount(all, { x: 10000, y: 10000, k: 1 }, viewport)).toBe(0);
  });

  test("finds the nearest node within tolerance", () => {
    const all = cards(10);
    const nearest = nearestNode(all, { x: 20, y: 20 }, 30);
    expect(nearest?.id).toBe("n0");
    expect(nearestNode(all, { x: 10000, y: 10000 }, 30)).toBeNull();
  });
});
