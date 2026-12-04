/**
 * Roll file-level edges up to visible folder containers.
 *
 * This is deliberately a pure edge transform: the caller decides which nodes
 * are visible and what container each node belongs to. That keeps collapsing,
 * filtering and layout independent from the folder-tree implementation.
 */
import type { GraphViewData, GraphViewEdge } from "./types";

export type ContainerOf = (nodeId: string) => string | null;

export interface RollupOptions {
  /** Keep edges whose endpoints collapse into the same container. */
  keepInternal?: boolean;
}

/**
 * Map each edge endpoint through `containerOf`, then merge equal
 * `(source, target, type)` triples by summing `count`.
 *
 * Edges whose endpoints disappear (`null`) are dropped. Self edges are kept
 * only with `keepInternal`; a folded folder normally hides its own internals.
 */
export function rollupEdges(
  edges: readonly GraphViewEdge[],
  containerOf: ContainerOf,
  options: RollupOptions = {},
): GraphViewEdge[] {
  const rolled = new Map<string, GraphViewEdge>();
  for (const edge of edges) {
    const source = containerOf(edge.source);
    const target = containerOf(edge.target);
    if (source === null || target === null) continue;
    if (!options.keepInternal && source === target) continue;
    const key = `${source}\u0000${target}\u0000${edge.type}`;
    const existing = rolled.get(key);
    if (existing) {
      existing.count = (existing.count ?? 1) + (edge.count ?? 1);
      continue;
    }
    rolled.set(key, {
      id: `${edge.type}:${source}->${target}`,
      source,
      target,
      type: edge.type,
      label: edge.label,
      count: edge.count ?? 1,
    });
  }
  return [...rolled.values()];
}

/** Roll the graph's edges; the caller owns which container nodes are visible. */
export function rollupGraph(
  data: GraphViewData,
  containerOf: ContainerOf,
  options: RollupOptions = {},
): GraphViewData {
  return { ...data, edges: rollupEdges(data.edges, containerOf, options) };
}
