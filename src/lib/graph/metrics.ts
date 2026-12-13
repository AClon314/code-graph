/**
 * Secondary-analysis metrics over the visible call graph.
 *
 * These are intentionally local and deterministic: the GUI already has the
 * nodes/edges, so an overlay should not wait for a new backend endpoint.
 * Metrics are candidates for review, not verdicts about code quality.
 */
import {
  computeCallBalances,
  type BalanceKind,
  type CallBalanceOptions,
} from "./balance";
import { nodeLabelOf } from "./node-kind";
import type { GraphViewData, GraphViewNode } from "./types";

export type MetricOverlay = "none" | "traffic" | "fragility" | "risk" | "balance";

export interface NodeMetric {
  fanIn: number;
  fanOut: number;
  traffic: number;
  /** Martin instability: Ce / (Ca + Ce), 0 = stable, 1 = unstable. */
  instability: number;
  pageRank: number;
  /** Member of a non-trivial call-graph SCC (or a self-call). */
  cycle: boolean;
  /** No callers and not obviously an entry/export/test surface. */
  dead: boolean;
  /** Review heuristic: 1 is closest to a balanced call tree. */
  balance: number;
  balanceKind: BalanceKind;
  /** Downstream nodes and longest shortest CALLS path. */
  reachable: number;
  callDepth: number;
  idealDepth: number;
}

export interface GraphMetrics {
  nodes: Map<string, NodeMetric>;
  maxTraffic: number;
  maxPageRank: number;
}

export const EMPTY_METRICS: GraphMetrics = {
  nodes: new Map(),
  maxTraffic: 0,
  maxPageRank: 0,
};

const EMPTY: NodeMetric = {
  fanIn: 0,
  fanOut: 0,
  traffic: 0,
  instability: 0,
  pageRank: 0,
  cycle: false,
  dead: false,
  balance: 1,
  balanceKind: "leaf",
  reachable: 0,
  callDepth: 0,
  idealDepth: 0,
};

const EXECUTABLE_LABELS = new Set(["function", "method", "constructor"]);
const DEAD_EXEMPT_LABELS = new Set(["route", "file", "folder"]);

export function computeGraphMetrics(
  data: GraphViewData,
  balanceOptions: CallBalanceOptions = {},
): GraphMetrics {
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  const ids = new Set(data.nodes.map((node) => node.id));
  for (const node of data.nodes) {
    incoming.set(node.id, new Set());
    outgoing.set(node.id, new Set());
  }

  for (const edge of data.edges) {
    if (edge.source === edge.target) continue;
    if (edge.type !== "CALLS") continue;
    if (!ids.has(edge.source) || !ids.has(edge.target)) continue;
    outgoing.get(edge.source)?.add(edge.target);
    incoming.get(edge.target)?.add(edge.source);
  }

  const selfCalls = new Set(
    data.edges
      .filter((edge) => edge.type === "CALLS" && edge.source === edge.target)
      .map((edge) => edge.source),
  );
  const cycles = cycleMembers(data.nodes, outgoing, selfCalls);
  const pageRank = computePageRank(data.nodes, outgoing, incoming);
  // Tests intentionally favour DAMP and duplicated assertions over a deep
  // production abstraction; do not rank test functions as balance problems.
  const balances = computeCallBalances(
    data.nodes.filter((node) => !node.isTest).map((node) => node.id),
    outgoing,
    balanceOptions,
  );
  const nodes = new Map<string, NodeMetric>();
  let maxTraffic = 0;
  let maxPageRank = 0;

  for (const node of data.nodes) {
    const fanIn = incoming.get(node.id)?.size ?? 0;
    const fanOut = outgoing.get(node.id)?.size ?? 0;
    const traffic = fanIn + fanOut;
    const rank = pageRank.get(node.id) ?? 0;
    const label = nodeLabelOf(node.label);
    const dead =
      fanIn === 0 &&
      !node.isEntry &&
      !node.isExported &&
      !node.isTest &&
      node.kind !== "file" &&
      node.kind !== "folder" &&
      !DEAD_EXEMPT_LABELS.has(label) &&
      EXECUTABLE_LABELS.has(label);
    const balance = balances.get(node.id);
    nodes.set(node.id, {
      fanIn,
      fanOut,
      traffic,
      instability: traffic === 0 ? 0 : fanOut / traffic,
      pageRank: rank,
      cycle: cycles.has(node.id),
      dead,
      balance: balance?.balance ?? 1,
      balanceKind: balance?.kind ?? "leaf",
      reachable: balance?.reachable ?? 0,
      callDepth: balance?.callDepth ?? 0,
      idealDepth: balance?.idealDepth ?? 0,
    });
    maxTraffic = Math.max(maxTraffic, traffic);
    maxPageRank = Math.max(maxPageRank, rank);
  }

  return { nodes, maxTraffic, maxPageRank };
}

export function metricFor(metrics: GraphMetrics, id: string): NodeMetric {
  return metrics.nodes.get(id) ?? EMPTY;
}

export interface RankedNode {
  node: GraphViewNode;
  metric: NodeMetric;
}

/** Sort nodes by the active overlay; `none` uses PageRank as a stable baseline. */
export function rankNodesForOverlay(
  data: GraphViewData,
  overlay: MetricOverlay,
  metrics = computeGraphMetrics(data),
): RankedNode[] {
  return data.nodes
    .map((node) => ({ node, metric: metricFor(metrics, node.id) }))
    .sort((left, right) => {
      const byMetric = compareMetrics(overlay, left.metric, right.metric);
      if (byMetric !== 0) return byMetric;
      return left.node.qualifiedName.localeCompare(right.node.qualifiedName);
    });
}

function compareMetrics(overlay: MetricOverlay, left: NodeMetric, right: NodeMetric): number {
  switch (overlay) {
    case "traffic":
      return (
        right.traffic - left.traffic || right.fanIn - left.fanIn || right.pageRank - left.pageRank
      );
    case "fragility":
      return (
        right.instability - left.instability ||
        right.traffic - left.traffic ||
        right.pageRank - left.pageRank
      );
    case "risk":
      return (
        Number(right.cycle) - Number(left.cycle) ||
        Number(right.dead) - Number(left.dead) ||
        right.traffic - left.traffic
      );
    case "balance":
      return (
        left.balance - right.balance ||
        right.reachable - left.reachable ||
        right.traffic - left.traffic
      );
    default:
      return right.pageRank - left.pageRank || right.traffic - left.traffic;
  }
}

export function rankingLabel(metric: MetricOverlay): string {
  switch (metric) {
    case "traffic":
      return "call traffic";
    case "fragility":
      return "instability";
    case "risk":
      return "cycles / dead";
    case "balance":
      return "call balance";
    default:
      return "PageRank";
  }
}

/** Quantize a non-negative value into five visual levels (0..4). */
export function metricLevel(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(4, Math.max(0, Math.floor((value / max) * 5)));
}

export function metricLabel(metric: MetricOverlay): string {
  switch (metric) {
    case "traffic":
      return "call traffic";
    case "fragility":
      return "instability";
    case "risk":
      return "cycles / dead";
    case "balance":
      return "call balance";
    default:
      return "no metric";
  }
}

function computePageRank(
  nodes: readonly GraphViewNode[],
  outgoing: ReadonlyMap<string, ReadonlySet<string>>,
  incoming: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, number> {
  const n = nodes.length;
  const rank = new Map(nodes.map((node) => [node.id, 1 / Math.max(n, 1)]));
  if (n === 0) return rank;
  const damping = 0.85;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    let dangling = 0;
    for (const node of nodes) {
      if ((outgoing.get(node.id)?.size ?? 0) === 0) dangling += rank.get(node.id) ?? 0;
    }
    const next = new Map<string, number>();
    const base = (1 - damping) / n + (damping * dangling) / n;
    for (const node of nodes) {
      let value = base;
      for (const source of incoming.get(node.id) ?? []) {
        const targets = outgoing.get(source);
        if (!targets?.size) continue;
        value += (damping * (rank.get(source) ?? 0)) / targets.size;
      }
      next.set(node.id, value);
    }
    for (const [id, value] of next) rank.set(id, value);
  }
  return rank;
}

function cycleMembers(
  nodes: readonly GraphViewNode[],
  outgoing: ReadonlyMap<string, ReadonlySet<string>>,
  selfCalls: ReadonlySet<string>,
): Set<string> {
  let index = 0;
  const indices = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const result = new Set<string>();

  const visit = (id: string): void => {
    indices.set(id, index);
    low.set(id, index);
    index += 1;
    stack.push(id);
    onStack.add(id);
    for (const target of outgoing.get(id) ?? []) {
      if (!indices.has(target)) {
        visit(target);
        low.set(id, Math.min(low.get(id)!, low.get(target)!));
      } else if (onStack.has(target)) {
        low.set(id, Math.min(low.get(id)!, indices.get(target)!));
      }
    }
    if (low.get(id) !== indices.get(id)) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
    } while (member !== id);
    if (component.length > 1 || selfCalls.has(id)) {
      for (const memberId of component) result.add(memberId);
    }
  };

  for (const node of nodes) {
    if (!indices.has(node.id)) visit(node.id);
  }
  return result;
}
