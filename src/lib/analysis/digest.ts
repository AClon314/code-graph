/**
 * Agent-facing graph digest.
 *
 * This module is deliberately headless: no DOM, no Svelte, no terminal. The
 * CLI, MCP adapter and (later) the UI can all render the same document, so an
 * agent never has to scrape a browser to learn what the graph contains.
 *
 * The digest is a *view* of one loaded graph, not a second graph model. It
 * reuses the same deterministic metrics and ranking rules as the MDjson panel.
 */
import type { BalanceKind } from "../graph/balance";
import { nodeLabelOf } from "../graph/node-kind";
import {
  computeGraphMetrics,
  rankingLabel,
  rankNodesForOverlay,
  type MetricOverlay,
  type NodeMetric,
} from "../graph/metrics";
import type { GraphViewData, GraphViewNode } from "../graph/types";
import {
  globalSymbolPathFor,
  type SymbolCandidate,
} from "../symbol-path";

export const DIGEST_SCHEMA_VERSION = 1;

export type DigestScopeKind = "symbol" | "file" | "repository";

export interface DigestOptions {
  project: string;
  /** Workspace root used to make portable display paths. */
  workspace?: string;
  scopeKind: DigestScopeKind;
  /** Canonical global path for the scope, e.g. `project//src/a.ts#Fn`. */
  scopePath: string;
  overlay?: MetricOverlay;
  page?: number;
  pageSize?: number | null;
  commit?: string | null;
  dirty?: boolean | null;
  indexedAt?: string | null;
}

export interface DigestNodeMetrics {
  fanIn: number;
  fanOut: number;
  traffic: number;
  instability: number;
  pageRank: number;
  cycle: boolean;
  dead: boolean;
  balance: number;
  balanceKind: BalanceKind;
  reachable: number;
  callDepth: number;
  idealDepth: number;
}

export interface DigestNode {
  id: string;
  kind: string;
  qualifiedName: string;
  name: string;
  path: string;
  file: string;
  line: number;
  column: number;
  metrics: DigestNodeMetrics;
  reasons: string[];
}

export interface DigestEdge {
  source: string;
  target: string;
  type: string;
  count: number;
}

export interface DigestCoverage {
  truncated: boolean;
  nodes: { total: number; returned: number };
  edges: { total: number; returned: number };
  bfsTruncated: boolean;
  repositoryNodesTruncated: boolean;
  repositoryEdgesTruncated: boolean;
  pageTruncated: boolean;
  /** null means the backend did not report unresolved edges. */
  unresolvedEdges: number | null;
  /** null means resolver coverage is unknown, not "no missing resolvers". */
  missingResolvers: string[] | null;
}

export interface DigestDocument {
  schemaVersion: number;
  project: string;
  root: string;
  commit: string | null;
  dirty: boolean | null;
  indexedAt: string | null;
  scope: {
    kind: DigestScopeKind;
    path: string;
    overlay: MetricOverlay;
    page: number;
    pageSize: number | null;
  };
  coverage: DigestCoverage;
  truncatedReason: string | null;
  nodes: DigestNode[];
  edges: DigestEdge[];
}

interface AggregateEdge extends DigestEdge {
  first: number;
}

/** Build one deterministic, paginated document from a loaded graph. */
export function buildDigest(
  graph: GraphViewData,
  options: DigestOptions,
): DigestDocument {
  const overlay = options.overlay ?? "none";
  const page = normalizePage(options.page);
  const pageSize = normalizePageSize(options.pageSize);
  const metrics = computeGraphMetrics(graph);
  const ranked = rankNodesForOverlay(graph, overlay, metrics);
  const totalNodes = ranked.length;
  const start = pageSize === null ? 0 : (page - 1) * pageSize;
  const visible = pageSize === null ? ranked : ranked.slice(start, start + pageSize);
  const idByNode = new Map(graph.nodes.map((node) => [node.id, digestId(node)]));
  const selected = new Set(visible.map(({ node }) => digestId(node)));
  const allEdges = aggregateEdges(graph, idByNode);
  const edges = allEdges.filter(
    (edge) => selected.has(edge.source) && selected.has(edge.target),
  );
  const pageTruncated = visible.length < totalNodes;
  const reasons = truncationReasons(graph, pageTruncated);

  return {
    schemaVersion: DIGEST_SCHEMA_VERSION,
    project: options.project,
    root: graph.root || options.scopePath,
    commit: options.commit ?? null,
    dirty: options.dirty ?? null,
    indexedAt: options.indexedAt ?? null,
    scope: {
      kind: options.scopeKind,
      path: options.scopePath,
      overlay,
      page,
      pageSize,
    },
    coverage: {
      truncated: reasons.length > 0,
      nodes: { total: totalNodes, returned: visible.length },
      edges: { total: allEdges.length, returned: edges.length },
      bfsTruncated: graph.truncated,
      repositoryNodesTruncated: Boolean(graph.nodesTruncated),
      repositoryEdgesTruncated: Boolean(graph.edgesTruncated),
      pageTruncated,
      unresolvedEdges: null,
      missingResolvers: null,
    },
    truncatedReason: reasons[0] ?? null,
    nodes: visible.map(({ node, metric }) =>
      digestNode(node, metric, options.workspace ?? "", options.project),
    ),
    edges,
  };
}

/** Markdown is the primary context format; it must stand alone. */
export function renderDigestMarkdown(digest: DigestDocument): string {
  const lines: string[] = [
    `# ${markdownText(digest.project || "code graph")}/`,
    "",
    "## Scope",
    "",
    `- kind: ${digest.scope.kind}`,
    `- path: \`${markdownText(digest.scope.path)}\``,
    `- overlay: ${markdownText(rankingLabel(digest.scope.overlay))}`,
    `- schema: ${digest.schemaVersion}`,
    `- commit: ${digest.commit ?? "unknown"}${digest.dirty === true ? " (dirty)" : ""}`,
    `- indexed: ${digest.indexedAt ?? "unknown"}`,
    `- nodes: ${digest.coverage.nodes.returned}/${digest.coverage.nodes.total}`,
    `- edges: ${digest.coverage.edges.returned}/${digest.coverage.edges.total}`,
    `- truncated: ${digest.truncatedReason ?? "none"}`,
    "",
    `## Nodes ranked by ${markdownText(rankingLabel(digest.scope.overlay))}`,
    "",
  ];
  if (digest.nodes.length === 0) {
    lines.push("No nodes in this scope.");
  } else {
    const start = digest.scope.pageSize === null ? 0 : (digest.scope.page - 1) * digest.scope.pageSize;
    digest.nodes.forEach((node, index) => {
      const label = node.file ? `${node.file}#${node.name}` : node.name;
      lines.push(
        `${start + index + 1}. [${markdownText(label)}](${node.path}) — ${metricText(node, digest.scope.overlay)}`,
      );
    });
  }
  lines.push("", "## Edges", "");
  if (digest.edges.length === 0) {
    lines.push("none");
  } else {
    for (const edge of digest.edges) {
      lines.push(
        `- ${markdownText(edge.source)} → ${markdownText(edge.target)} (${markdownText(edge.type)}${edge.count > 1 ? ` ×${edge.count}` : ""})`,
      );
    }
  }
  if (digest.coverage.pageTruncated) {
    lines.push("", `Page ${digest.scope.page}; use --page / --page-size to read more.`);
  }
  return `${lines.join("\n")}\n`;
}

export function renderDigestJson(digest: DigestDocument): string {
  return `${JSON.stringify(digest, null, 2)}\n`;
}

function digestNode(
  node: GraphViewNode,
  metric: NodeMetric,
  workspace: string,
  project: string,
): DigestNode {
  const path = globalSymbolPathFor(node as SymbolCandidate, workspace, project);
  return {
    id: digestId(node),
    kind:
      node.kind === "file" || node.kind === "folder" ? node.kind : nodeLabelOf(node.label),
    qualifiedName: node.qualifiedName,
    name: node.name,
    path: path.toDisplay(),
    file: node.filePath ?? path.file ?? "",
    line: positiveInteger(node.startLine),
    column: positiveInteger(node.startColumn),
    metrics: {
      fanIn: metric.fanIn,
      fanOut: metric.fanOut,
      traffic: metric.traffic,
      instability: metric.instability,
      pageRank: metric.pageRank,
      cycle: metric.cycle,
      dead: metric.dead,
      balance: metric.balance,
      balanceKind: metric.balanceKind,
      reachable: metric.reachable,
      callDepth: metric.callDepth,
      idealDepth: metric.idealDepth,
    },
    reasons: metricReasons(metric),
  };
}

function metricReasons(metric: NodeMetric): string[] {
  const reasons: string[] = [];
  if (metric.cycle) reasons.push("cycle: non-trivial SCC or self-call");
  if (metric.dead) reasons.push("dead candidate: no callers and not exported/entry/test");
  if (metric.instability >= 0.8 && metric.traffic > 0) reasons.push("unstable: fan-out dominates");
  if (metric.balanceKind === "deep") {
    reasons.push(
      `balance candidate: call depth ${metric.callDepth} exceeds ideal ${metric.idealDepth}`,
    );
  } else if (metric.balanceKind === "flat") {
    reasons.push(
      `balance candidate: call depth ${metric.callDepth} is below ideal ${metric.idealDepth}`,
    );
  }
  return reasons;
}

function aggregateEdges(
  graph: GraphViewData,
  idByNode: ReadonlyMap<string, string>,
): DigestEdge[] {
  const byKey = new Map<string, AggregateEdge>();
  graph.edges.forEach((edge, index) => {
    const source = idByNode.get(edge.source) ?? edge.source;
    const target = idByNode.get(edge.target) ?? edge.target;
    const type = edge.type || "EDGE";
    const key = `${source}\u0000${target}\u0000${type}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += edge.count ?? 1;
      return;
    }
    byKey.set(key, { source, target, type, count: edge.count ?? 1, first: index });
  });
  return [...byKey.values()]
    .sort((left, right) => left.first - right.first)
    .map((edge) => ({
      source: edge.source,
      target: edge.target,
      type: edge.type,
      count: edge.count,
    }));
}

function digestId(node: GraphViewNode): string {
  return node.qualifiedName && node.qualifiedName !== "?" ? node.qualifiedName : node.id;
}

function truncationReasons(graph: GraphViewData, pageTruncated: boolean): string[] {
  const reasons: string[] = [];
  if (graph.truncated) reasons.push("bfs-budget");
  if (graph.nodesTruncated) reasons.push("repository-map-nodes");
  if (graph.edgesTruncated) reasons.push("repository-map-edges");
  if (pageTruncated) reasons.push("page");
  return reasons;
}

function metricText(node: DigestNode, overlay: MetricOverlay): string {
  const metrics = node.metrics;
  switch (overlay) {
    case "traffic":
      return `traffic ${metrics.traffic} (in ${metrics.fanIn}, out ${metrics.fanOut})`;
    case "fragility":
      return `instability ${metrics.instability.toFixed(2)} (in ${metrics.fanIn}, out ${metrics.fanOut})`;
    case "risk": {
      const flags = [metrics.cycle ? "cycle" : "", metrics.dead ? "dead" : ""].filter(Boolean);
      return flags.length > 0 ? `risk: ${flags.join(", ")}` : "no cycle/dead flags";
    }
    case "balance":
      return `balance ${metrics.balance.toFixed(2)} (${metrics.balanceKind}, depth ${metrics.callDepth}/${metrics.idealDepth}, ${metrics.reachable} downstream)`;
    default:
      return `PageRank ${metrics.pageRank.toFixed(4)}`;
  }
}

function normalizePage(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(1, Math.trunc(value)) : 1;
}

function normalizePageSize(value: number | null | undefined): number | null {
  if (value === null) return null;
  if (value === undefined) return 20;
  if (!Number.isFinite(value)) return null;
  return Math.max(1, Math.trunc(value));
}

function positiveInteger(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 1;
}

function markdownText(value: string): string {
  return value.replace(/([\\`*_[\]()])/g, "\\$1");
}
