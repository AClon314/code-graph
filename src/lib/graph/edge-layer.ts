import type { SelectionRelation } from "./selection";
import type { LaidOutEdge } from "./layout";

export interface EdgeBatch {
  kind: string;
  d: string;
  /** Manual arrowheads; SVG marker-end only paints at the end of the whole path. */
  arrows: string;
  count: number;
  edgeIds: string[];
}

export const MAX_SVG_EDGE_BATCH_EDGES = 2000;

export interface EdgePartition {
  individual: LaidOutEdge[];
  batch: LaidOutEdge[];
}

/** Selected, direct and path edges stay individual; the rest can be batched. */
export function partitionEdges(
  edges: LaidOutEdge[],
  selection: SelectionRelation | null,
  selectedEdgeId: string,
): EdgePartition {
  if (!selection) {
    return {
      individual: edges.filter((edge) => edge.id === selectedEdgeId),
      batch: edges.filter((edge) => edge.id !== selectedEdgeId),
    };
  }
  const individual: LaidOutEdge[] = [];
  const batch: LaidOutEdge[] = [];
  for (const edge of edges) {
    if (selection.edges.has(edge.id) || edge.id === selectedEdgeId) individual.push(edge);
    else batch.push(edge);
  }
  return { individual, batch };
}

function pathFor(edge: LaidOutEdge): string {
  if (edge.points.length === 0) return "";
  return edge.points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
}

function arrowFor(edge: LaidOutEdge): string {
  if (edge.points.length < 2) return "";
  const end = edge.points[edge.points.length - 1];
  const previous = edge.points[edge.points.length - 2];
  const dx = end.x - previous.x;
  const dy = end.y - previous.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return "";
  const ux = dx / length;
  const uy = dy / length;
  const px = -uy;
  const py = ux;
  const tipX = end.x;
  const tipY = end.y;
  const baseX = end.x - ux * 10;
  const baseY = end.y - uy * 10;
  const half = 5;
  return `M${tipX.toFixed(2)} ${tipY.toFixed(2)} L${(baseX + px * half).toFixed(2)} ${(baseY + py * half).toFixed(2)} L${(baseX - px * half).toFixed(2)} ${(baseY - py * half).toFixed(2)} Z`;
}

/**
 * Merge unrelated edges into one SVG path per edge kind. This is the cheap
 * first EdgeLayer slice: selected/direct/path edges stay individual, so their
 * markers, dots and click targets keep their current semantics.
 */
export function groupEdgePaths(
  edges: LaidOutEdge[],
  kindOf: (id: string) => string,
): EdgeBatch[] {
  const groups = new Map<string, EdgeBatch>();
  for (const edge of edges) {
    const d = pathFor(edge);
    if (!d) continue;
    const kind = kindOf(edge.id) || "EDGE";
    const arrows = arrowFor(edge);
    const group = groups.get(kind);
    if (group) {
      group.d = `${group.d} ${d}`;
      group.arrows = `${group.arrows} ${arrows}`;
      group.count += 1;
      group.edgeIds.push(edge.id);
    } else {
      groups.set(kind, { kind, d, arrows, count: 1, edgeIds: [edge.id] });
    }
  }
  return [...groups.values()];
}

export function edgeBatchMode(total: number): "svg" | "canvas" {
  return total > MAX_SVG_EDGE_BATCH_EDGES ? "canvas" : "svg";
}

function distanceToSegment(
  point: { x: number; y: number },
  start: { x: number; y: number },
  end: { x: number; y: number },
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared),
  );
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

/** Nearest polyline to a graph-space point; used for edge hit testing. */
export function nearestEdge(
  edges: LaidOutEdge[],
  point: { x: number; y: number },
  tolerance: number,
): LaidOutEdge | null {
  let best: LaidOutEdge | null = null;
  let bestDistance = tolerance;
  for (const edge of edges) {
    for (let index = 1; index < edge.points.length; index += 1) {
      const distance = distanceToSegment(point, edge.points[index - 1], edge.points[index]);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = edge;
      }
    }
  }
  return best;
}
