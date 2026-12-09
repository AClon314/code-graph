/** Small coordinate helpers shared by flat and compound layout paths. */
import type { ElkExtendedEdge, ElkPoint } from "./elk-types";
import type { LaidOutNode, LayoutDirection } from "./layout";

const SELF_LOOP_OFFSET = 30;

export function uniqueEdgeId(id: string, index: number, seen: Set<string>): string {
  let next = id;
  let suffix = 1;
  while (seen.has(next)) {
    next = `${id}:${index}-${suffix++}`;
  }
  seen.add(next);
  return next;
}

export function pointsFromElk(edge: ElkExtendedEdge): Array<{ x: number; y: number }> {
  const section = edge.sections?.[0];
  if (!section) return [];
  const points: ElkPoint[] = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
  return points.map((point) => ({ x: round(point.x), y: round(point.y) }));
}

export function selfLoopPoints(node: LaidOutNode): Array<{ x: number; y: number }> {
  const right = round(node.x + node.width);
  const centerX = round(node.x + node.width / 2);
  const startY = round(node.y + node.height * 0.62);
  const top = round(node.y);
  const loopX = round(right + SELF_LOOP_OFFSET);
  const loopY = round(top - SELF_LOOP_OFFSET);
  return [
    { x: right, y: startY },
    { x: loopX, y: startY },
    { x: loopX, y: loopY },
    { x: centerX, y: loopY },
    { x: centerX, y: top },
  ];
}

export function fallbackPoints(
  source: LaidOutNode,
  target: LaidOutNode,
  direction: LayoutDirection,
): Array<{ x: number; y: number }> {
  if (direction === "RIGHT") {
    const start = { x: round(source.x + source.width), y: round(source.y + source.height / 2) };
    const end = { x: round(target.x), y: round(target.y + target.height / 2) };
    const midX = round((start.x + end.x) / 2);
    return [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
  }

  const start = { x: round(source.x + source.width / 2), y: round(source.y + source.height) };
  const end = { x: round(target.x + target.width / 2), y: round(target.y) };
  const midY = round((start.y + end.y) / 2);
  return [start, { x: start.x, y: midY }, { x: end.x, y: midY }, end];
}

export function round(value: number): number {
  const finite = Number.isFinite(value) ? value : 0;
  return Math.round(finite * 100) / 100;
}
