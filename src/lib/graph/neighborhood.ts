import type { NeighborhoodProgress } from "./loading";
import type {
  GraphSource,
  GraphViewData,
  GraphViewEdge,
  GraphViewNode,
  SymbolBundle,
  SymbolConnection,
} from "./types";

export type NeighborhoodDirection = "both" | "callers" | "callees";

/** null means no depth limit (expand until the source stops). */
export type NeighborhoodDepth = number | null;

export interface NeighborhoodOptions {
  /** Total hop limit; null is unlimited. */
  depth?: NeighborhoodDepth;
  /** Caller-only hop limit; undefined inherits `depth`. */
  depthCallers?: NeighborhoodDepth;
  /** Callee-only hop limit; undefined inherits `depth`. */
  depthCallees?: NeighborhoodDepth;
  direction?: NeighborhoodDirection;
  maxNodes?: number;
  /** Already-fetched root bundle; avoids a redundant /api/symbol request. */
  rootBundle?: SymbolBundle;
  /** Called as the BFS discovers/fetches symbols; must not block loading. */
  onProgress?: (progress: NeighborhoodProgress) => void;
  /** Last completed total for the same query, used as a stable lower bound. */
  knownTotal?: number;
  /** Cancel an in-flight BFS; aborted requests reject with AbortError. */
  signal?: AbortSignal;
}

interface LoadedRecord {
  /** Actual graph id (normally the bundle's qualified name). */
  id: string;
  /** Reference used to fetch the record (`qn` or `#id`). */
  ref: string;
  depth: number;
  callerHops: number;
  calleeHops: number;
  bundle: SymbolBundle;
}

interface ConnectionEntry {
  connection: SymbolConnection;
  side: "caller" | "callee";
}

const DEFAULT_DEPTH = 2;
const DEFAULT_MAX_NODES = 200;
/** Safety ceiling for an empty depth field; the graph badge reports overflow. */
export const MAX_UNBOUNDED_NODES = 500;

/**
 * Breadth-first local call graph around `root`.
 *
 * Only `GraphSource.symbol` is used: cbm's impact/trace endpoints don't expose
 * the caller/callee direction consistently, and the GUI needs both directions
 * for its 1–3 hop navigator.
 *
 * A failed root is fatal (otherwise the UI has nothing to render). A failed
 * neighbour is skipped; the rest of the BFS keeps going. `truncated` is set
 * when the node budget, or the depth boundary, prevents us from following a
 * connection that we know exists.
 */
export async function loadNeighborhood(
  source: GraphSource,
  project: string,
  root: string,
  options: NeighborhoodOptions = {},
): Promise<GraphViewData> {
  const depth = normalizeDepth(options.depth);
  const callerDepth =
    options.depthCallers === undefined ? depth : normalizeDepth(options.depthCallers);
  const calleeDepth =
    options.depthCallees === undefined ? depth : normalizeDepth(options.depthCallees);
  const direction = options.direction ?? "both";
  const maxNodes = normalizeMaxNodes(options.maxNodes);
  const report = options.onProgress ?? (() => {});
  const signal = options.signal;

  throwIfAborted(signal);
  let rootBundle: SymbolBundle;
  if (options.rootBundle) {
    rootBundle = options.rootBundle;
    const initial = Math.max(rootTotal(rootBundle, direction), options.knownTotal ?? 0);
    report({ phase: "neighbors", fetched: 1, queued: 0, total: initial });
  } else {
    report({ phase: "root", fetched: 0, queued: 0, total: Math.max(1, options.knownTotal ?? 0) });
    try {
      rootBundle = await source.symbol(project, root, { signal });
    } catch (cause) {
      if (signal?.aborted) throw abortError();
      throw new Error(
        `Failed to load root symbol "${root}" in project "${project}": ${errorMessage(cause)}`,
        { cause },
      );
    }
    const initial = Math.max(rootTotal(rootBundle, direction), options.knownTotal ?? 0);
    report({ phase: "neighbors", fetched: 1, queued: 0, total: initial });
  }

  const rootRecord = makeRootRecord(root, rootBundle);

  function blockedByDepth(record: LoadedRecord, side: "caller" | "callee"): boolean {
    if (depth !== null && record.depth >= depth) return true;
    if (side === "caller" && callerDepth !== null && record.callerHops >= callerDepth) {
      return true;
    }
    if (side === "callee" && calleeDepth !== null && record.calleeHops >= calleeDepth) {
      return true;
    }
    return false;
  }

  function canFollow(record: LoadedRecord, side: "caller" | "callee"): boolean {
    return !blockedByDepth(record, side);
  }
  let fetched = 1;
  let total = Math.max(rootTotal(rootBundle, direction), options.knownTotal ?? 0);
  const nodes = new Map<string, GraphViewNode>();
  const edges = new Map<string, GraphViewEdge>();
  const records = new Map<string, LoadedRecord>();
  const byId = new Map<string, LoadedRecord>();
  const queue: LoadedRecord[] = [];
  let truncated = false;

  addRecord(rootRecord);
  queue.push(rootRecord);

  while (queue.length > 0) {
    throwIfAborted(signal);
    const current = queue.shift()!;
    if (depth !== null && current.depth >= depth) continue;

    for (const entry of connectionsFor(current.bundle, direction)) {
      if (!canFollow(current, entry.side)) continue;
      const connection = entry.connection;
      const ref = connectionRef(connection);
      if (!ref) continue;

      if (ref === current.id) {
        // Recursive call: keep it as a self edge so the renderer can draw a loop.
        link(current.id, current.id, entry.side, edgeType(connection));
        continue;
      }

      const known = records.get(ref);
      if (known) {
        link(current.id, known.id, entry.side, edgeType(connection));
        continue;
      }

      if (nodes.size >= maxNodes) {
        truncated = true;
        continue;
      }

      let bundle: SymbolBundle;
      try {
        bundle = await source.symbol(project, ref, { signal });
      } catch {
        if (signal?.aborted) throw abortError();
        // A missing caller/callee must not kill the rest of the graph.
        fetched += 1;
        total = Math.max(total, fetched + queue.length);
        report({ phase: "neighbors", fetched, queued: queue.length, total });
        continue;
      }
      fetched += 1;
      total = Math.max(total, fetched + queue.length);
      report({ phase: "neighbors", fetched, queued: queue.length, total });

      const id = bundleId(bundle, ref);
      const existing = byId.get(id);
      if (existing) {
        // Two refs (#id and qn) can resolve to the same node.
        records.set(ref, existing);
        link(current.id, existing.id, entry.side, edgeType(connection));
        continue;
      }

      const record: LoadedRecord = {
        id,
        ref,
        depth: current.depth + 1,
        callerHops: current.callerHops + (entry.side === "caller" ? 1 : 0),
        calleeHops: current.calleeHops + (entry.side === "callee" ? 1 : 0),
        bundle,
      };
      addRecord(record);
      queue.push(record);
      link(current.id, record.id, entry.side, edgeType(connection));
    }
  }

  // The depth boundary is also a budget. Look at bundles on the last layer:
  // if they still have an unfetched connection, the graph is incomplete.
  if (!truncated && (depth !== null || callerDepth !== null || calleeDepth !== null)) {
    for (const record of records.values()) {
      for (const entry of connectionsFor(record.bundle, direction)) {
        if (!blockedByDepth(record, entry.side)) continue;
        const ref = connectionRef(entry.connection);
        if (ref && ref !== record.id && !records.has(ref)) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
  }

  report({ phase: "neighbors", fetched: Math.max(fetched, total), queued: 0, total: Math.max(fetched, total) });

  return {
    root: rootRecord.id,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    truncated,
  };

  function addRecord(record: LoadedRecord): void {
    if (nodes.has(record.id)) {
      const existing = byId.get(record.id);
      if (existing) records.set(record.ref, existing);
      return;
    }
    const node = bundleNode(record.bundle, record.ref);
    nodes.set(node.id, node);
    records.set(record.ref, record);
    records.set(record.id, record);
    byId.set(record.id, record);
  }

  function link(
    current: string,
    neighbour: string,
    side: "caller" | "callee",
    type: string,
  ): void {
    if (side === "caller") addEdge(neighbour, current, type);
    else addEdge(current, neighbour, type);
  }

  function addEdge(source: string, target: string, type: string): void {
    if (source === target && !nodes.has(source)) return;
    const key = `${source}\u0000${target}\u0000${type}`;
    if (edges.has(key)) return;
    edges.set(key, {
      id: `${type}:${source}->${target}`,
      source,
      target,
      type,
    });
  }
}

function abortError(): Error {
  const error = new Error("graph load aborted");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function rootTotal(bundle: SymbolBundle, direction: NeighborhoodDirection): number {
  const refs = new Set<string>();
  for (const entry of connectionsFor(bundle, direction)) {
    const ref = connectionRef(entry.connection);
    if (ref) refs.add(ref);
  }
  return 1 + refs.size;
}

function makeRootRecord(root: string, bundle: SymbolBundle): LoadedRecord {
  return {
    id: bundleId(bundle, root),
    ref: root,
    depth: 0,
    callerHops: 0,
    calleeHops: 0,
    bundle,
  };
}

function normalizeDepth(value: NeighborhoodOptions["depth"]): NeighborhoodDepth {
  if (value === null) return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  return DEFAULT_DEPTH;
}

function normalizeMaxNodes(value: number | undefined): number {
  if (value === undefined) return DEFAULT_MAX_NODES;
  if (value === Number.POSITIVE_INFINITY) return value;
  if (!Number.isFinite(value)) return DEFAULT_MAX_NODES;
  return Math.max(1, Math.trunc(value));
}

function bundleId(bundle: SymbolBundle, fallback: string): string {
  const qualified = bundle.node.qualifiedName;
  return qualified && qualified !== "?" ? qualified : fallback;
}

function bundleNode(bundle: SymbolBundle, fallback: string): GraphViewNode {
  const { id, ...rest } = bundle.node;
  const qualifiedName = bundleId(bundle, fallback);
  return {
    ...rest,
    qualifiedName,
    id: qualifiedName,
    symbolId: id,
    kind: "symbol",
  };
}

function connectionsFor(
  bundle: SymbolBundle,
  direction: NeighborhoodDirection,
): ConnectionEntry[] {
  const rows: ConnectionEntry[] = [];
  if (direction === "both" || direction === "callers") {
    rows.push(...bundle.callers.map((connection) => ({ connection, side: "caller" as const })));
  }
  if (direction === "both" || direction === "callees") {
    rows.push(...bundle.callees.map((connection) => ({ connection, side: "callee" as const })));
  }
  return rows;
}

function connectionRef(connection: SymbolConnection): string {
  const qualified = connection.qualifiedName;
  if (qualified && qualified !== "?") return qualified;
  if (connection.id !== undefined) return `#${connection.id}`;
  return "";
}

function edgeType(connection: SymbolConnection): string {
  return connection.type || "CALLS";
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Reconstruct the root bundle from an already-loaded graph. A depth change
 * from the unbounded view can then reuse the exact caller/callee lists instead
 * of asking cbm for the same root again; that request is the part most likely
 * to fail on a transiently unhealthy HTTP listener.
 */
export function bundleFromGraph(
  data: GraphViewData,
  nodeId: string,
): SymbolBundle | undefined {
  const node = data.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return undefined;
  const byId = new Map(data.nodes.map((candidate) => [candidate.id, candidate]));
  const callers: SymbolConnection[] = [];
  const callees: SymbolConnection[] = [];
  for (const edge of data.edges) {
    if (edge.target === nodeId && edge.source !== nodeId) {
      const caller = byId.get(edge.source);
      if (caller) callers.push(connectionFor(caller, edge.type));
    }
    if (edge.source === nodeId && edge.target !== nodeId) {
      const callee = byId.get(edge.target);
      if (callee) callees.push(connectionFor(callee, edge.type));
    }
  }
  const { symbolId, ...rest } = node;
  return {
    node: { ...rest, id: symbolId },
    callers,
    callees,
  };
}

function connectionFor(node: GraphViewNode, type: string): SymbolConnection {
  return {
    id: node.symbolId,
    type,
    label: node.label,
    name: node.name,
    qualifiedName: node.qualifiedName,
    filePath: node.filePath,
    startLine: node.startLine,
    startColumn: node.startColumn,
  };
}
