import type { GraphViewData, GraphViewNode } from "./types";

export type NeighborDirection = "callers" | "callees";
export type NavigationDirection = NeighborDirection | "sibling";

/**
 * A navigation trail from an ancestor to the deepest visited descendant.
 *
 * W/S keeps this trail when they walk along it. A/D and direct selection start
 * a new trail, so the next W/S follows the new branch instead of the old one.
 */
export type NavigationPath = readonly string[];

/** First direct caller/callee in graph order. */
export function firstNeighbor(
  data: GraphViewData,
  nodeId: string,
  direction: NeighborDirection,
): GraphViewNode | undefined {
  const ids = new Set<string>();
  for (const edge of data.edges) {
    if (direction === "callers" && edge.target === nodeId && edge.source !== nodeId) {
      ids.add(edge.source);
    }
    if (direction === "callees" && edge.source === nodeId && edge.target !== nodeId) {
      ids.add(edge.target);
    }
  }
  return data.nodes.find((node) => ids.has(node.id));
}

function hasNeighbor(
  data: GraphViewData,
  sourceId: string,
  targetId: string,
  direction: NeighborDirection,
): boolean {
  return data.edges.some((edge) =>
    direction === "callers"
      ? edge.target === sourceId && edge.source === targetId && edge.source !== edge.target
      : edge.source === sourceId && edge.target === targetId && edge.source !== edge.target,
  );
}

/**
 * Siblings are nodes reached by the same first caller. Root nodes (no caller)
 * share the empty parent slot, so they are siblings of each other too.
 */
export function siblingNodes(data: GraphViewData, nodeId: string): GraphViewNode[] {
  const node = data.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return [];
  const parent = firstNeighbor(data, nodeId, "callers")?.id ?? "";
  return data.nodes.filter((candidate) => {
    const candidateParent = firstNeighbor(data, candidate.id, "callers")?.id ?? "";
    return candidateParent === parent;
  });
}

/** Adjacent sibling in stable graph order; no wrap-around. */
export function adjacentSibling(
  data: GraphViewData,
  nodeId: string,
  offset: -1 | 1,
): GraphViewNode | undefined {
  const siblings = siblingNodes(data, nodeId);
  const index = siblings.findIndex((node) => node.id === nodeId);
  return index < 0 ? undefined : siblings[index + offset];
}

/**
 * Pure helper behind the callers/callees/sibling keyboard navigation.
 *
 * When a trail is supplied, W/S follows the remembered adjacent node as long
 * as that edge still exists. Otherwise it falls back to graph order.
 */
export function navigationTarget(
  graph: GraphViewData,
  currentId: string,
  direction: NavigationDirection,
  offset = 1,
  path: NavigationPath = [],
): GraphViewNode | undefined {
  if (direction === "sibling") {
    return adjacentSibling(graph, currentId, offset < 0 ? -1 : 1);
  }
  const step = direction === "callees" ? 1 : -1;
  const index = path.indexOf(currentId);
  if (index >= 0) {
    const rememberedId = path[index + step];
    if (rememberedId && hasNeighbor(graph, currentId, rememberedId, direction)) {
      const remembered = graph.nodes.find((node) => node.id === rememberedId);
      if (remembered) return remembered;
    }
  }
  return firstNeighbor(graph, currentId, direction);
}

/**
 * Extend or replace the trail after a W/S move.
 *
 * Moving into a remembered node keeps the full trail (climbing W then
 * descending S returns to the deepest node). Choosing a different branch
 * truncates the old suffix and appends/prepends the new node.
 */
export function rememberNavigationPath(
  path: NavigationPath,
  currentId: string,
  targetId: string,
  direction: NeighborDirection,
): string[] {
  const next = [...path];
  const step = direction === "callees" ? 1 : -1;
  const index = next.indexOf(currentId);
  if (index >= 0 && next[index + step] === targetId) return next;
  if (index < 0) {
    next.splice(0, next.length, currentId);
  } else if (direction === "callers" && index === 0) {
    // Walking above the root of the remembered trail preserves its suffix.
    next.unshift(targetId);
    return next;
  } else if (direction === "callees" && index === next.length - 1) {
    // Walking below the deepest remembered node extends the trail.
    next.push(targetId);
    return next;
  } else {
    // A different branch at an intermediate node replaces the old suffix.
    next.splice(index + 1);
  }
  if (direction === "callees") next.push(targetId);
  else next.unshift(targetId);
  return next;
}
