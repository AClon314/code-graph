import type { GraphViewData, GraphViewEdge, GraphViewNode } from "./types";

export interface RelatedSelection {
  nodes: Set<string>;
  edges: Set<string>;
}

export type NodeRelation = "active" | "direct" | "path" | "unrelated";
export type EdgeRelation = "direct" | "path" | "unrelated";
export type DirectRole = "caller" | "callee" | "both" | "none";
export type EdgeDirection = "in" | "out" | "both" | "none";

/** Selection split into focus / first hop / transitive path / context. */
export interface SelectionRelation extends RelatedSelection {
  activeId: string;
  directNodes: Set<string>;
  directEdges: Set<string>;
  pathNodes: Set<string>;
  pathEdges: Set<string>;
  directRoles: Map<string, DirectRole>;
}

/**
 * Nodes that participate in the selected node's call paths: transitive
 * callers (ancestors) and callees (descendants), not every node in the
 * undirected component. This keeps a sibling branch out of focus mode instead
 * of treating "shares the root" as related.
 */
export function relatedSelection(
  data: GraphViewData,
  selectedId: string,
): RelatedSelection {
  const nodes = new Set<string>();
  const edges = new Set<string>();
  if (!selectedId || !data.nodes.some((node) => node.id === selectedId)) {
    return { nodes, edges };
  }

  const forward = new Map<string, string[]>();
  const backward = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, from: string, to: string): void => {
    const list = map.get(from);
    if (list) list.push(to);
    else map.set(from, [to]);
  };
  for (const edge of data.edges) {
    add(forward, edge.source, edge.target);
    add(backward, edge.target, edge.source);
  }

  const walk = (adjacency: Map<string, string[]>): void => {
    const queue = [selectedId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of adjacency.get(current) ?? []) {
        if (nodes.has(next)) continue;
        nodes.add(next);
        queue.push(next);
      }
    }
  };
  nodes.add(selectedId);
  walk(forward);
  walk(backward);

  for (const edge of data.edges) {
    if (nodes.has(edge.source) && nodes.has(edge.target)) edges.add(edge.id);
  }
  return { nodes, edges };
}

/**
 * Split the related subgraph into the parts a selected node should show:
 * active, incident (1-hop) edges/nodes, transitive path pieces, and the rest.
 *
 * `relatedSelection` intentionally stays transitive for focus mode and camera
 * fit cycling; this function adds the direct layer without changing it.
 */
export function selectionRelation(
  data: GraphViewData,
  selectedId: string,
): SelectionRelation {
  const empty = (): SelectionRelation => ({
    activeId: "",
    nodes: new Set(),
    edges: new Set(),
    directNodes: new Set(),
    directEdges: new Set(),
    pathNodes: new Set(),
    pathEdges: new Set(),
    directRoles: new Map(),
  });
  if (!selectedId || !data.nodes.some((node) => node.id === selectedId)) {
    return empty();
  }

  const related = relatedSelection(data, selectedId);
  const directNodes = new Set<string>();
  const directEdges = new Set<string>();
  const directRoles = new Map<string, DirectRole>();
  for (const edge of data.edges) {
    if (edge.source !== selectedId && edge.target !== selectedId) continue;
    directEdges.add(edge.id);
    if (edge.source !== selectedId) directNodes.add(edge.source);
    if (edge.target !== selectedId) directNodes.add(edge.target);
    if (edge.source === selectedId && edge.target === selectedId) continue;
    const other = edge.source === selectedId ? edge.target : edge.source;
    const role: DirectRole = edge.target === selectedId ? "caller" : "callee";
    const previous = directRoles.get(other);
    directRoles.set(other, previous && previous !== role ? "both" : role);
  }
  directNodes.delete(selectedId);

  const pathNodes = new Set(
    [...related.nodes].filter((id) => id !== selectedId && !directNodes.has(id)),
  );
  const pathEdges = new Set(
    [...related.edges].filter((id) => !directEdges.has(id)),
  );
  return {
    ...related,
    activeId: selectedId,
    directNodes,
    directEdges,
    pathNodes,
    pathEdges,
    directRoles,
  };
}

export function nodeRelation(
  nodeId: string,
  selection: SelectionRelation | null,
): NodeRelation {
  if (!selection?.activeId) return "unrelated";
  if (selection.activeId === nodeId) return "active";
  if (selection.directNodes.has(nodeId)) return "direct";
  if (selection.pathNodes.has(nodeId)) return "path";
  return "unrelated";
}

export function edgeRelation(
  edgeId: string,
  selection: SelectionRelation | null,
): EdgeRelation {
  if (!selection?.activeId) return "unrelated";
  if (selection.directEdges.has(edgeId)) return "direct";
  if (selection.pathEdges.has(edgeId)) return "path";
  return "unrelated";
}

export function edgeDirection(
  edge: Pick<GraphViewEdge, "source" | "target">,
  selectedId: string,
): EdgeDirection {
  if (!selectedId) return "none";
  const from = edge.source === selectedId;
  const to = edge.target === selectedId;
  if (from && to) return "both";
  if (to) return "in";
  if (from) return "out";
  return "none";
}

/**
 * The selected node's ancestor/descendant paths, preserving edge order and the
 * original root/truncated flags. Used by the "focus only" re-layout.
 */
export function focusSubgraph(data: GraphViewData, selectedId: string): GraphViewData {
  const related = relatedSelection(data, selectedId);
  if (related.nodes.size === 0) return data;
  return {
    root: data.root,
    nodes: data.nodes.filter((node) => related.nodes.has(node.id)),
    edges: data.edges.filter((edge) => related.edges.has(edge.id)),
    truncated: data.truncated,
  };
}

/** Stable class tokens for third-party theme authors. */
export function nodeRelationshipClass(
  node: Pick<GraphViewNode, "id">,
  selection: SelectionRelation | null,
): string {
  if (selection === null || !selection.activeId) return "";
  const relation = nodeRelation(node.id, selection);
  return relation === "unrelated" ? "is-unrelated" : `is-${relation} is-related`;
}

export function edgeRelationshipClass(
  edge: Pick<GraphViewEdge, "id">,
  selection: SelectionRelation | null,
): string {
  if (selection === null || !selection.activeId) return "";
  const relation = edgeRelation(edge.id, selection);
  return relation === "unrelated" ? "is-unrelated" : `is-${relation} is-related`;
}
