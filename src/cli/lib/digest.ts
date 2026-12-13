/** Load one scope and turn it into the headless agent digest. */
import { spawnSync } from "node:child_process";

import { resolveCbmBaseUrl } from "../../lib/cbm-discovery.ts";
import type { DigestScopeKind } from "../../lib/analysis/digest.ts";
import { CbmHttpSource } from "../../lib/graph/cbm-http.ts";
import { loadGraphView } from "../../lib/graph/load.ts";
import { loadNeighborhood } from "../../lib/graph/neighborhood.ts";
import type { GraphViewData } from "../../lib/graph/types.ts";
import { GlobalSymbolPath, toUnixPath } from "../../lib/symbol-path.ts";
import { qualifiedNameForPath } from "../../lib/state/symbol-path-entry.ts";
import { resolveProject } from "./project.ts";

export interface DigestLoadOptions {
  root: string;
  backend: "cbm" | "scip";
  project?: string;
  scipProject?: string;
  cbm?: string;
  path?: string;
  graph?: string;
  depth: number;
  maxNodes: number;
}

export interface LoadedDigestGraph {
  graph: GraphViewData;
  project: string;
  scopeKind: DigestScopeKind;
  scopePath: string;
}

/** Resolve a path/project into one graph without touching UI state. */
export async function loadDigestGraph(options: DigestLoadOptions): Promise<LoadedDigestGraph> {
  const rawPath = options.path?.trim() ?? "";
  const path = rawPath ? new GlobalSymbolPath(rawPath, options.root) : null;
  const project = path?.project || options.project;
  const resolved = await resolveProject(
    options.root,
    options.backend,
    options.backend === "scip" ? options.scipProject : project,
  );
  const scopePath = path?.hasFile
    ? `${path.project || resolved.project}//${path.file}${path.symbol ? `#${path.symbol}` : ""}`
    : path?.project
      ? `${path.project}//`
      : `${resolved.project}//`;

  if (options.graph) {
    const loaded = await loadGraphView({ graph: options.graph });
    const scoped = path?.file ? filterByFile(loaded, path.file) : loaded;
    return {
      graph: scoped,
      project: resolved.project,
      scopeKind: path?.file ? "file" : "repository",
      scopePath,
    };
  }

  const endpoint = await resolveCbmBaseUrl(options.cbm);
  const source = new CbmHttpSource({ baseUrl: endpoint.baseUrl, project: resolved.project });
  const symbolRef =
    path?.symbol && !/^L\d+C\d+$/.test(path.symbol)
      ? qualifiedNameForPath(path, resolved.project)
      : "";
  if (symbolRef) {
    const graph = await loadNeighborhood(source, resolved.project, symbolRef, {
      depth: options.depth,
      direction: "both",
      maxNodes: options.maxNodes,
    });
    return { graph, project: resolved.project, scopeKind: "symbol", scopePath };
  }

  const repository = await source.repository(resolved.project);
  if (!repository) throw new Error("cbm did not return a repository map");
  const scoped = path?.file ? filterByFile(repository, path.file) : repository;
  return {
    graph: scoped,
    project: resolved.project,
    scopeKind: path?.file ? "file" : "repository",
    scopePath,
  };
}

/** Best-effort git metadata; null means "not a git checkout / unknown". */
export function readGitState(root: string): {
  commit: string | null;
  dirty: boolean | null;
} {
  const commit = runGit(root, ["rev-parse", "--short", "HEAD"]);
  if (commit === null) return { commit: null, dirty: null };
  const status = runGit(root, ["status", "--porcelain"]);
  return { commit, dirty: status === null ? null : status.length > 0 };
}

function runGit(root: string, args: string[]): string | null {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

function filterByFile(graph: GraphViewData, file: string): GraphViewData {
  const target = normalizeFile(file);
  const nodes = graph.nodes.filter((node) => {
    if (!node.filePath) return false;
    const candidate = normalizeFile(node.filePath);
    return candidate === target || candidate.endsWith(`/${target}`) || target.endsWith(`/${candidate}`);
  });
  const ids = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
  return {
    ...graph,
    root: nodes[0]?.id ?? graph.root,
    nodes,
    edges,
    repository: false,
    nodesTruncated: graph.nodesTruncated,
    edgesTruncated: graph.edgesTruncated,
  };
}

function normalizeFile(value: string): string {
  return toUnixPath(value).replace(/^\.?\//, "");
}
