/**
 * Build the Markdown/JSON context shown by the MDjson panel and copied by the
 * toolbar. The canonical identity is a `GlobalSymbolPath`; callers/callees are
 * keyed by their compact global path so the payload stays readable and does
 * not duplicate the absolute workspace root.
 *
 * With no active node the panel ranks the visible graph by the selected
 * overlay. This is intentionally a local, deterministic view over data the UI
 * already has: changing page or page size never waits for a backend request.
 */
import type {
  GraphViewData,
  GraphViewNode,
  SymbolBundle,
  SymbolConnection,
  SymbolNode,
} from "./graph/types";
import type { BalanceKind } from "./graph/balance";
import {
  computeGraphMetrics,
  rankingLabel,
  rankNodesForOverlay,
  type MetricOverlay,
  type NodeMetric,
} from "./graph/metrics";
import {
  GlobalSymbolPath,
  basenamePath,
  globalSymbolPathFor,
  type SymbolCandidate,
} from "./symbol-path";

export type CopyMode = "svg" | "absolute" | "relative" | "markdown";
export type SaveMode = "svg";
export type DetailMode = "raw" | "preview" | "json";

export interface AiLink {
  label: string;
  file: string;
  line: number;
  column: number;
  symbolPath: string;
  location: string;
}

export interface AiJson {
  self: string;
  location: string;
  callers: Record<string, AiLink>;
  callees: Record<string, AiLink>;
}

export interface AiContext {
  kind: "symbol";
  path: GlobalSymbolPath;
  markdown: string;
  json: AiJson;
}

export interface AiRankingRow {
  id: string;
  path: string;
  label: string;
  file: string;
  line: number;
  column: number;
  location: string;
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

export interface AiRankingJson {
  scope: string;
  overlay: MetricOverlay;
  metric: string;
  page: number;
  pageSize: number | null;
  total: number;
  nodes: AiRankingRow[];
}

export interface AiRankingContext {
  kind: "ranking";
  markdown: string;
  json: AiRankingJson;
  page: number;
  pageSize: number | null;
  total: number;
}

export type AiDocument = AiContext | AiRankingContext;

export interface AiRankingOptions {
  overlay?: MetricOverlay;
  page?: number;
  pageSize?: number | null;
}

type AiTarget = SymbolNode | GraphViewNode;

const DEFAULT_PAGE_SIZE = 20;

/** Build both representations from one bundle; null when there is no symbol. */
export function buildAiContext(
  bundle: SymbolBundle | null,
  focusNode: GraphViewNode | null,
  cwd: string,
  project = "",
): AiContext | null {
  const target = bundle?.node ?? focusNode;
  if (!target) return null;

  const path = globalSymbolPathFor(target, cwd, project);
  const callers = bundle?.callers ?? [];
  const callees = bundle?.callees ?? [];
  const markdown = markdownFor(path, target, callers, callees, project);
  const json = jsonFor(path, target, callers, callees, project);
  return { kind: "symbol", path, markdown, json };
}

/** Rank the current graph when no node is active. */
export function buildRankingContext(
  graph: GraphViewData | null,
  cwd: string,
  project = "",
  options: AiRankingOptions = {},
): AiRankingContext | null {
  if (!graph || graph.nodes.length === 0) return null;

  const overlay = options.overlay ?? "none";
  const page = normalizePage(options.page);
  const pageSize = normalizePageSize(options.pageSize);
  const metrics = computeGraphMetrics(graph);
  const ranked = rankNodesForOverlay(graph, overlay, metrics);
  const total = ranked.length;
  const start = pageSize === null ? 0 : (page - 1) * pageSize;
  const visible = pageSize === null ? ranked : ranked.slice(start, start + pageSize);
  const nodes = visible.map(({ node, metric }) => rankingRow(node, metric, cwd, project));
  const scope = project || basenamePath(cwd) || "cwd";
  const json: AiRankingJson = {
    scope: `${scope}/`,
    overlay,
    metric: rankingLabel(overlay),
    page,
    pageSize,
    total,
    nodes,
  };
  return {
    kind: "ranking",
    markdown: rankingMarkdown(scope, overlay, page, pageSize, total, start, nodes),
    json,
    page,
    pageSize,
    total,
  };
}

function markdownFor(
  path: GlobalSymbolPath,
  target: AiTarget,
  callers: readonly SymbolConnection[],
  callees: readonly SymbolConnection[],
  project: string,
): string {
  const folder = path.project || basenamePath(path.folder) || "cwd";
  const lines: string[] = [`# ${markdownText(folder)}/`];
  if (path.file) {
    lines.push(`## ${markdownText(path.file)}`);
    if (path.symbol) lines.push(`### \\#${markdownText(path.symbol)}`);
    lines.push(path.toLocation(target.startLine, target.startColumn));
  } else {
    lines.push(`### \\#${markdownText(target.name)}`);
  }
  lines.push("", "#### Callers");
  lines.push(...linkLines(callers, path.folder, project), "", "#### Callees");
  lines.push(...linkLines(callees, path.folder, project));
  return `${lines.join("\n")}\n`;
}

function linkLines(
  connections: readonly SymbolConnection[],
  cwd: string,
  project: string,
): string[] {
  // "none" is prose, not a one-item list. Ordered lists make caller/callee
  // responses match the ranked MDjson lists and keep numbering visible.
  if (connections.length === 0) return ["none"];
  return connections.map((connection, index) => {
    const path = globalSymbolPathFor(connection as SymbolCandidate, cwd, project);
    const label = `${path.file || connection.filePath || connection.qualifiedName}#${
      connection.name || symbolTail(connection.qualifiedName)
    }`;
    return `${index + 1}. [${markdownText(label)}](${path.toLocation(connection.startLine, connection.startColumn)})`;
  });
}

function rankingRow(
  node: GraphViewNode,
  metric: NodeMetric,
  cwd: string,
  project: string,
): AiRankingRow {
  const path = globalSymbolPathFor(node, cwd, project);
  const label = node.name || symbolTail(node.qualifiedName);
  return {
    id: node.id,
    path: path.toDisplay(),
    label,
    file: path.file || node.filePath || "",
    line: positiveInteger(node.startLine),
    column: positiveInteger(node.startColumn),
    location: path.toLocation(node.startLine, node.startColumn),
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
  };
}

function rankingMarkdown(
  scope: string,
  overlay: MetricOverlay,
  page: number,
  pageSize: number | null,
  total: number,
  start: number,
  rows: readonly AiRankingRow[],
): string {
  const lines = [
    `# ${markdownText(scope)}/`,
    "",
    `## Ranked by ${markdownText(rankingLabel(overlay))}`,
    "",
  ];
  if (rows.length === 0) {
    lines.push("No nodes on this page.");
  } else {
    rows.forEach((row, index) => {
      const label = row.file ? `${row.file}#${row.label}` : row.label;
      lines.push(
        `${start + index + 1}. [${markdownText(label)}](${row.location}) — ${rankingMetricText(row, overlay)}`,
      );
    });
  }
  const pages =
    pageSize === null ? "all rows" : `page ${page} of ${Math.max(1, Math.ceil(total / pageSize))}`;
  lines.push("", `${total} node${total === 1 ? "" : "s"} · ${pages}`);
  return `${lines.join("\n")}\n`;
}

function rankingMetricText(row: AiRankingRow, overlay: MetricOverlay): string {
  switch (overlay) {
    case "traffic":
      return `traffic ${row.traffic} (in ${row.fanIn}, out ${row.fanOut})`;
    case "fragility":
      return `instability ${row.instability.toFixed(2)} (in ${row.fanIn}, out ${row.fanOut})`;
    case "risk": {
      const flags = [row.cycle ? "cycle" : "", row.dead ? "dead" : ""].filter(Boolean);
      return flags.length > 0 ? `risk: ${flags.join(", ")}` : "no cycle/dead flags";
    }
    case "balance":
      return `balance ${row.balance.toFixed(2)} (${row.balanceKind}, depth ${row.callDepth}/${row.idealDepth}, ${row.reachable} downstream)`;
    default:
      return `PageRank ${row.pageRank.toFixed(4)}`;
  }
}

function jsonFor(
  path: GlobalSymbolPath,
  target: AiTarget,
  callers: readonly SymbolConnection[],
  callees: readonly SymbolConnection[],
  project: string,
): AiJson {
  return {
    self: path.toDisplay(),
    location: path.toLocation(target.startLine, target.startColumn),
    callers: linksJson(callers, path.folder, project),
    callees: linksJson(callees, path.folder, project),
  };
}

function linksJson(
  connections: readonly SymbolConnection[],
  cwd: string,
  project: string,
): Record<string, AiLink> {
  const links: Record<string, AiLink> = {};
  for (const connection of connections) {
    const path = globalSymbolPathFor(connection as SymbolCandidate, cwd, project);
    const key = path.toDisplay() || connection.qualifiedName;
    links[key] = {
      label: connection.name || symbolTail(connection.qualifiedName),
      file: path.file || connection.filePath || "",
      line: positiveInteger(connection.startLine),
      column: positiveInteger(connection.startColumn),
      symbolPath: path.toDisplay(),
      location: path.toLocation(connection.startLine, connection.startColumn),
    };
  }
  return links;
}

function symbolTail(qualifiedName: string): string {
  return qualifiedName.split(".").at(-1) ?? qualifiedName;
}

function markdownText(value: string): string {
  return value.replace(/([\\`*_[\]()])/g, "\\$1");
}

function positiveInteger(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 1;
}

function normalizePage(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(1, Math.trunc(value)) : 1;
}

function normalizePageSize(value: number | null | undefined): number | null {
  if (value === null) return null;
  if (value === undefined) return DEFAULT_PAGE_SIZE;
  if (!Number.isFinite(value)) return null;
  return Math.max(1, Math.trunc(value));
}
