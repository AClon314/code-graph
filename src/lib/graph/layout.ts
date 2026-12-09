import ELK from "elkjs/lib/elk.bundled.js";
import ELKApi from "elkjs/lib/elk-api.js";
import type { ElkExtendedEdge, ElkNode, ElkPoint } from "elkjs/lib/elk-api.js";

import type { GraphViewData } from "./types";

export interface LaidOutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidOutEdge {
  id: string;
  source: string;
  target: string;
  points: Array<{ x: number; y: number }>;
}

export interface LaidOutFolder {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
  /** Compound containers; only file-level graphs populate this. */
  folders?: LaidOutFolder[];
}

export type LayoutDirection = "DOWN" | "UP" | "LEFT" | "RIGHT";
export type LayoutAlgorithm = "layered" | "force" | "grid";

export const NODE_WIDTH = 180;
export const NODE_HEIGHT = 64;

const PADDING_TOP = 56;
const PADDING_LEFT = 48;
const PADDING_BOTTOM = 48;
const PADDING_RIGHT = 80;
const SELF_LOOP_OFFSET = 30;

const BASE_LAYOUT_OPTIONS = {
  "elk.padding": `[top=${PADDING_TOP},left=${PADDING_LEFT},bottom=${PADDING_BOTTOM},right=${PADDING_RIGHT}]`,
  "elk.spacing.nodeNode": "64",
  "elk.layered.spacing.nodeNodeBetweenLayers": "96",
  "elk.layered.spacing.edgeNodeBetweenLayers": "40",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "28",
  "elk.layered.nodePlacement.favorStraightEdges": "true",
  "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
  "elk.layered.cycleBreaking.strategy": "GREEDY",
  "elk.separateConnectedComponents": "true",
  "elk.spacing.componentComponent": "80",
};

function layoutOptions(
  algorithm: LayoutAlgorithm,
  direction: LayoutDirection,
): Record<string, string> {
  return {
    ...BASE_LAYOUT_OPTIONS,
    "elk.algorithm": algorithm,
    // Layered routes around node boxes; force has no layered router.
    "elk.edgeRouting": algorithm === "layered" ? "ORTHOGONAL" : "POLYLINE",
    "elk.direction": direction,
    ...(algorithm === "force" ? { "elk.force.iterations": "300" } : {}),
  };
}

/**
 * Create the browser-safe ELK instance. elkjs' bundled fake worker exports its
 * Worker constructor only when `self` is not visible (or when `document` is
 * present). Node/Bun expose `self` without `document`, so briefly hide it while
 * requiring the bundled worker. The returned fake worker uses setTimeout.
 */
export interface LayoutRunOptions {
  signal?: AbortSignal;
  /** Browser URL for elkjs' real Web Worker; Node/TUI omit it. */
  workerUrl?: string;
}

function abortError(): Error {
  const error = new Error("Layout aborted");
  error.name = "AbortError";
  return error;
}

/** elkjs' bundled fake worker has a no-op terminate path that can throw. */
function terminateElk(elk: InstanceType<typeof ELK>): void {
  try {
    elk.terminateWorker();
  } catch {
    // No real worker (tests / unsupported host): nothing to terminate.
  }
}

let pooledWorkerElk: InstanceType<typeof ELK> | null = null;
let pooledWorkerUrl = "";

/** Reuse one browser worker across layouts so CDP/perf tooling sees a stable target. */
function pooledElk(workerUrl: string): InstanceType<typeof ELK> {
  if (pooledWorkerElk && pooledWorkerUrl === workerUrl) return pooledWorkerElk;
  pooledWorkerElk = createElk(workerUrl);
  pooledWorkerUrl = workerUrl;
  return pooledWorkerElk;
}

function resetPooledElk(): void {
  const elk = pooledWorkerElk;
  pooledWorkerElk = null;
  pooledWorkerUrl = "";
  if (elk) terminateElk(elk);
}

export function createElk(workerUrl?: string): InstanceType<typeof ELK> {
  if (workerUrl && typeof Worker !== "undefined") {
    try {
      // Use elk-api directly: elk.bundled always replaces a supplied worker
      // factory when workerUrl is present. This path gives us a real worker we
      // can terminate on AbortSignal.
      return new ELKApi({
        workerUrl,
        workerFactory: (url) => new Worker(url ?? workerUrl),
      });
    } catch (cause) {
      console.warn("[code-graph] ELK worker unavailable; falling back to main thread", cause);
    }
  }
  const globalScope = globalThis as unknown as { self?: unknown };
  const savedSelf = globalScope.self;
  const hideSelf = typeof document === "undefined" && savedSelf !== undefined;
  try {
    if (hideSelf) globalScope.self = undefined;
    return new ELK();
  } finally {
    if (hideSelf) globalScope.self = savedSelf;
  }
}

/**
 * Layout a `GraphViewData` snapshot with ELK's layered algorithm.
 *
 * Self edges are routed by hand: ELK's layered router can drop or flatten
 * them, and the UI must always show a recursive call as a visible loop.
 * Coordinates are rounded so repeated layouts of the same input are stable.
 */
export async function layoutGraphView(
  data: GraphViewData,
  direction: LayoutDirection = "DOWN",
  algorithm: LayoutAlgorithm = "layered",
  options: LayoutRunOptions = {},
): Promise<GraphLayout> {
  if (algorithm === "grid" && !data.compound) {
    return gridLayout(data.nodes, data.edges);
  }
  if (data.compound || data.fileLevel) {
    return layoutCompoundGraph(
      data,
      direction === "DOWN" ? "RIGHT" : direction,
      algorithm === "grid" ? "layered" : algorithm,
      options,
    );
  }
  const nodes = data.nodes.map((node) => ({
    id: node.id,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  }));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: ElkExtendedEdge[] = [];
  const seenIds = new Set<string>();
  const edgeIdByIndex = new Map<number, string>();

  data.edges.forEach((edge, index) => {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) return;
    const id = uniqueEdgeId(edge.id || `edge:${index}`, index, seenIds);
    edgeIdByIndex.set(index, id);
    if (edge.source === edge.target) {
      return;
    }
    edges.push({
      id,
      sources: [edge.source],
      targets: [edge.target],
    });
  });

  const graph: ElkNode = {
    id: "code-graph",
    layoutOptions: layoutOptions(algorithm, direction),
    children: nodes,
    edges,
  };

  let positioned: PositionedGraph | null = null;
  try {
    const elk = options.workerUrl ? pooledElk(options.workerUrl) : createElk();
    const result = await layoutWithElk(elk, graph, options.signal, Boolean(options.workerUrl));
    const elkNodes = (result.children ?? []).map((child) => ({
      id: child.id,
      x: round(child.x ?? 0),
      y: round(child.y ?? 0),
      width: round(child.width ?? NODE_WIDTH),
      height: round(child.height ?? NODE_HEIGHT),
    }));
    const elkEdges = new Map<string, ElkExtendedEdge>();
    for (const edge of (result.edges ?? []) as ElkExtendedEdge[]) {
      if (edge.id) elkEdges.set(edge.id, edge);
    }
    positioned = {
      nodes: elkNodes,
      width: round(result.width ?? 0),
      height: round(result.height ?? 0),
      edges: elkEdges,
    };
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    // Last-resort deterministic layout if a host cannot start ELK's bundled
    // worker at all.
    positioned = fallbackPosition(nodes, edges, direction);
  }

  const positions = new Map<string, LaidOutNode>();
  for (const node of positioned.nodes) positions.set(node.id, node);
  const elkEdges = positioned.edges;

  const laidOutEdges: LaidOutEdge[] = [];
  data.edges.forEach((edge, index) => {
    if (!positions.has(edge.source) || !positions.has(edge.target)) return;
    const id = edgeIdByIndex.get(index);
    if (!id) return;
    if (edge.source === edge.target) {
      laidOutEdges.push({
        id,
        source: edge.source,
        target: edge.target,
        points: selfLoopPoints(positions.get(edge.source)!),
      });
      return;
    }

    const routed = elkEdges.get(id);
    const points = routed ? pointsFromElk(routed) : [];
    laidOutEdges.push({
      id,
      source: edge.source,
      target: edge.target,
      points:
        points.length >= 2
          ? points
          : fallbackPoints(positions.get(edge.source)!, positions.get(edge.target)!, direction),
    });
  });

  // Ensure the hand-routed loops are inside the exported view box.
  let maxX = positioned.width;
  let maxY = positioned.height;
  for (const edge of laidOutEdges) {
    for (const point of edge.points) {
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }

  return {
    width: Math.max(maxX, PADDING_LEFT + PADDING_RIGHT),
    height: Math.max(maxY, PADDING_TOP + PADDING_BOTTOM),
    nodes: [...positions.values()],
    edges: laidOutEdges,
  };
}

/** Run ELK without letting an aborted worker completion overwrite the caller. */
function layoutWithElk(
  elk: InstanceType<typeof ELK>,
  graph: ElkNode,
  signal?: AbortSignal,
  keepWorker = false,
): Promise<ElkNode> {
  if (signal?.aborted) {
    if (keepWorker) resetPooledElk();
    else terminateElk(elk);
    return Promise.reject(abortError());
  }
  const request = elk.layout(graph);
  if (!signal) {
    return request.finally(() => terminateElk(elk));
  }
  return new Promise((resolve, reject) => {
    const cleanup = (terminate: boolean): void => {
      signal.removeEventListener("abort", onAbort);
      if (terminate) {
        if (keepWorker) resetPooledElk();
        else terminateElk(elk);
      }
    };
    const onAbort = (): void => {
      cleanup(true);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    request.then(
      (value) => {
        cleanup(!keepWorker);
        resolve(value);
      },
      (cause) => {
        cleanup(true);
        reject(cause);
      },
    );
  });
}

interface PositionedGraph {
  nodes: LaidOutNode[];
  width: number;
  height: number;
  edges: Map<string, ElkExtendedEdge>;
}

/**
 * Deterministic layered fallback for environments where elkjs' bundled fake
 * worker cannot start. The browser path still uses ELK; this path only keeps
 * tests/SSR from turning a graph into an empty canvas.
 */
function fallbackPosition(
  nodes: Array<{ id: string; width: number; height: number }>,
  edges: ElkExtendedEdge[],
  direction: LayoutDirection,
): PositionedGraph {
  const ids = nodes.map((node) => node.id);
  const layers = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of ids) {
    adjacency.set(id, []);
    indegree.set(id, 0);
  }

  for (const edge of edges) {
    const source = edge.sources[0];
    const target = edge.targets[0];
    if (!source || !target || !adjacency.has(source) || !adjacency.has(target)) continue;
    adjacency.get(source)!.push(target);
    indegree.set(target, (indegree.get(target) ?? 0) + 1);
  }

  const queue = ids.filter((id) => (indegree.get(id) ?? 0) === 0);
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (!layers.has(id)) layers.set(id, 0);
    const current = layers.get(id) ?? 0;
    for (const target of adjacency.get(id) ?? []) {
      layers.set(target, Math.max(layers.get(target) ?? 0, current + 1));
      indegree.set(target, (indegree.get(target) ?? 1) - 1);
      if ((indegree.get(target) ?? 0) === 0) queue.push(target);
    }
  }

  // Cycles never enter the Kahn queue. Give each remaining component layers
  // via a BFS so recursive call cycles do not all collapse into one row.
  for (const id of ids) {
    if (layers.has(id)) continue;
    layers.set(id, 0);
    const pending = [id];
    while (pending.length > 0) {
      const current = pending.shift()!;
      const depth = layers.get(current) ?? 0;
      for (const target of adjacency.get(current) ?? []) {
        if (layers.has(target)) continue;
        layers.set(target, depth + 1);
        pending.push(target);
      }
    }
  }

  const byLayer = new Map<number, string[]>();
  for (const id of ids) {
    const layer = layers.get(id) ?? 0;
    const row = byLayer.get(layer) ?? [];
    row.push(id);
    byLayer.set(layer, row);
  }
  const layerRows = [...byLayer.entries()].sort(([a], [b]) => a - b);

  const positioned: LaidOutNode[] = [];
  let maxX = PADDING_LEFT + PADDING_RIGHT;
  let maxY = PADDING_TOP + PADDING_BOTTOM;
  layerRows.forEach(([, row], layerIndex) => {
    row.forEach((id, rowIndex) => {
      const node = nodes.find((candidate) => candidate.id === id)!;
      const x =
        direction === "RIGHT"
          ? PADDING_LEFT + layerIndex * (NODE_WIDTH + 96)
          : PADDING_LEFT + rowIndex * (NODE_WIDTH + 64);
      const y =
        direction === "RIGHT"
          ? PADDING_TOP + rowIndex * (NODE_HEIGHT + 64)
          : PADDING_TOP + layerIndex * (NODE_HEIGHT + 96);
      const placed: LaidOutNode = {
        id,
        x: round(x),
        y: round(y),
        width: round(node.width),
        height: round(node.height),
      };
      positioned.push(placed);
      maxX = Math.max(maxX, placed.x + placed.width + PADDING_RIGHT);
      maxY = Math.max(maxY, placed.y + placed.height + PADDING_BOTTOM);
    });
  });

  return { nodes: positioned, width: maxX, height: maxY, edges: new Map() };
}

export function gridLayout(
  nodes: readonly GraphViewData["nodes"][number][],
  edges: GraphViewData["edges"] = [],
): GraphLayout {
  const columns = Math.ceil(Math.sqrt(nodes.length));
  const gapX = 64;
  const gapY = 56;
  const placed: LaidOutNode[] = nodes.map((node, index) => ({
    id: node.id,
    x: round(PADDING_LEFT + (index % columns) * (NODE_WIDTH + gapX)),
    y: round(PADDING_TOP + Math.floor(index / columns) * (NODE_HEIGHT + gapY)),
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  }));
  const byId = new Map(placed.map((node) => [node.id, node]));
  const laidOutEdges: LaidOutEdge[] = [];
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) continue;
    laidOutEdges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      points:
        edge.source === edge.target
          ? selfLoopPoints(source)
          : [
              { x: round(source.x + source.width / 2), y: round(source.y + source.height / 2) },
              { x: round(target.x + target.width / 2), y: round(target.y + target.height / 2) },
            ],
    });
  }
  const width = Math.max(
    PADDING_LEFT + PADDING_RIGHT,
    (placed.at(-1)?.x ?? 0) + NODE_WIDTH + PADDING_RIGHT,
  );
  const rows = Math.ceil(nodes.length / columns);
  const height = Math.max(
    PADDING_TOP + PADDING_BOTTOM,
    PADDING_TOP + rows * NODE_HEIGHT + Math.max(rows - 1, 0) * gapY + PADDING_BOTTOM,
  );
  return { width: round(width), height: round(height), nodes: placed, edges: laidOutEdges };
}

function uniqueEdgeId(id: string, index: number, seen: Set<string>): string {
  let next = id;
  let suffix = 1;
  while (seen.has(next)) {
    next = `${id}:${index}-${suffix++}`;
  }
  seen.add(next);
  return next;
}

function pointsFromElk(edge: ElkExtendedEdge): Array<{ x: number; y: number }> {
  const section = edge.sections?.[0];
  if (!section) return [];
  const points: ElkPoint[] = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
  return points.map((point) => ({ x: round(point.x), y: round(point.y) }));
}

function selfLoopPoints(node: LaidOutNode): Array<{ x: number; y: number }> {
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

function fallbackPoints(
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

function round(value: number): number {
  const finite = Number.isFinite(value) ? value : 0;
  return Math.round(finite * 100) / 100;
}


/**
 * File/folder graphs use ELK's compound mode: folders are real containers and
 * files are their children. Edges stay at the root so ELK can route between
 * containers. The returned folder rectangles are absolute canvas coordinates.
 */
async function layoutCompoundGraph(
  data: GraphViewData,
  direction: LayoutDirection,
  algorithm: LayoutAlgorithm,
  options: LayoutRunOptions = {},
): Promise<GraphLayout> {
  const folderIds = new Set(
    data.nodes.filter((node) => node.kind === "folder").map((node) => node.id),
  );
  const nodeById = new Map(data.nodes.map((node) => [node.id, node]));
  const childrenOf = new Map<string, GraphViewData["nodes"]>();
  for (const node of data.nodes) {
    const rawParent = node.parentFolder;
    const parent =
      rawParent && rawParent !== node.id && folderIds.has(rawParent) ? rawParent : "";
    const siblings = childrenOf.get(parent) ?? [];
    siblings.push(node);
    childrenOf.set(parent, siblings);
  }

  const visiting = new Set<string>();
  const toElk = (node: GraphViewData["nodes"][number]): ElkNode => {
    if (node.kind !== "folder") {
      return { id: node.id, width: NODE_WIDTH, height: NODE_HEIGHT };
    }
    visiting.add(node.id);
    const children = (childrenOf.get(node.id) ?? [])
      .filter((child) => !visiting.has(child.id))
      .map(toElk);
    visiting.delete(node.id);
    return {
      id: node.id,
      layoutOptions: {
        // Reserve the top strip for the folder label and collapse button.
        "elk.padding": "[top=38,left=18,bottom=18,right=18]",
        "elk.spacing.nodeNode": "32",
      },
      children,
    };
  };

  const roots = (childrenOf.get("") ?? []).map(toElk);
  const edges: ElkExtendedEdge[] = [];
  data.edges.forEach((edge, index) => {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) return;
    if (edge.source === edge.target) return;
    edges.push({
      id: `compound-edge:${index}`,
      sources: [edge.source],
      targets: [edge.target],
    });
  });

  const graph: ElkNode = {
    id: "code-graph",
    layoutOptions: {
      ...layoutOptions(algorithm, direction),
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.padding": "[top=24,left=24,bottom=24,right=48]",
      "elk.spacing.nodeNode": "32",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
    },
    children: roots,
    edges,
  };

  let result: ElkNode;
  try {
    const elk = options.workerUrl ? pooledElk(options.workerUrl) : createElk();
    result = await layoutWithElk(elk, graph, options.signal, Boolean(options.workerUrl));
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    // Keep the canvas usable when a host cannot start ELK's worker; the flat
    // grid is less pretty but still preserves every file card.
    return gridLayout(data.nodes, data.edges);
  }

  const nodes: LaidOutNode[] = [];
  const folders: LaidOutFolder[] = [];
  const seen = new Set<string>();
  const visit = (child: ElkNode, offsetX: number, offsetY: number, depth: number): void => {
    if (seen.has(child.id)) return;
    seen.add(child.id);
    const x = offsetX + (child.x ?? 0);
    const y = offsetY + (child.y ?? 0);
    const width = child.width ?? NODE_WIDTH;
    const height = child.height ?? NODE_HEIGHT;
    if (folderIds.has(child.id)) {
      folders.push({
        id: child.id,
        x: round(x),
        y: round(y),
        width: round(Math.max(width, 140)),
        height: round(Math.max(height, 64)),
        depth,
      });
    } else {
      nodes.push({ id: child.id, x: round(x), y: round(y), width: round(width), height: round(height) });
    }
    for (const nested of child.children ?? []) visit(nested, x, y, depth + 1);
  };
  for (const child of result.children ?? []) visit(child, 0, 0, 1);

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const laidOutEdges: LaidOutEdge[] = [];
  data.edges.forEach((edge, index) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) return;
    laidOutEdges.push({
      id: edge.id || `edge:${index}`,
      source: edge.source,
      target: edge.target,
      points:
        edge.source === edge.target
          ? selfLoopPoints(source)
          : fallbackPoints(source, target, direction),
    });
  });

  let maxX = result.width ?? 0;
  let maxY = result.height ?? 0;
  for (const item of [...nodes, ...folders]) {
    maxX = Math.max(maxX, item.x + item.width);
    maxY = Math.max(maxY, item.y + item.height);
  }
  for (const edge of laidOutEdges) {
    for (const point of edge.points) {
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  return {
    width: round(maxX + PADDING_RIGHT),
    height: round(maxY + PADDING_BOTTOM),
    nodes,
    edges: laidOutEdges,
    folders,
  };
}
