import type {
  GraphSource,
  GraphViewData,
  SymbolBundle,
  SymbolConnection,
  SymbolNode,
} from "./types";
import type { FetchLike } from "../cbm-endpoint";
import type { GraphSourceOptions } from "./types";

export interface CbmHttpOptions {
  /** cbm HTTP base; empty means same-origin (Vite dev proxy). */
  baseUrl?: string;
  /** Project selected in the UI. cbm's HTTP API is project-scoped. */
  project: string;
  fetchImpl?: FetchLike;
}

interface CbmNode {
  id?: number;
  label?: string;
  name?: string;
  qualified_name?: string;
  file_path?: string;
  start_line?: number;
  start_column?: number;
  end_line?: number;
  docstring?: string;
  is_entry?: boolean;
  is_test?: boolean;
  is_exported?: boolean;
}

interface CbmConnection extends CbmNode {
  type?: string;
}

interface CbmSymbol {
  node?: CbmNode;
  callers?: { items?: CbmConnection[] };
  callees?: { items?: CbmConnection[] };
}

interface CbmRepositoryEdge {
  id?: number;
  source?: number;
  target?: number;
  type?: string;
}

interface CbmRepository {
  nodes?: CbmNode[];
  edges?: CbmRepositoryEdge[];
  nodes_truncated?: boolean;
  edges_truncated?: boolean;
}

/**
 * cbm's HTTP API is intentionally thin; the neighborhood loader only needs
 * `/api/symbol`, so this adapter exposes exactly that endpoint.
 */
export class CbmHttpSource implements GraphSource {
  readonly baseUrl: string;
  readonly project: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: CbmHttpOptions) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
    this.project = options.project;
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
  }

  async symbol(
    project: string,
    ref: string,
    options: GraphSourceOptions = {},
  ): Promise<SymbolBundle> {
    const params: Record<string, string> = { project };
    if (ref.startsWith("#")) params.id = ref.slice(1);
    else params.qn = ref;
    const json = await this.get<CbmSymbol>("/api/symbol", params, options.signal);
    if (!json.node) throw new Error(`cbm: symbol not found: ${ref}`);
    return {
      node: mapNode(json.node),
      callers: (json.callers?.items ?? []).map(mapConnection),
      callees: (json.callees?.items ?? []).map(mapConnection),
    };
  }

  async repository(
    project: string,
    options: GraphSourceOptions = {},
  ): Promise<GraphViewData> {
    const json = await this.get<CbmRepository>(
      "/api/repository-map",
      { project },
      options.signal,
    );
    const nodes = (json.nodes ?? []).flatMap((node) => {
      if (node.id === undefined) return [];
      return [{
        ...mapNode(node),
        id: String(node.id),
        symbolId: node.id,
        kind: "symbol" as const,
      }];
    });
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = (json.edges ?? []).flatMap((edge, index) => {
      if (edge.source === undefined || edge.target === undefined) return [];
      const source = String(edge.source);
      const target = String(edge.target);
      if (!nodeIds.has(source) || !nodeIds.has(target)) return [];
      return [{
        id: String(edge.id ?? `${edge.type ?? "EDGE"}:${source}->${target}:${index}`),
        source,
        target,
        type: edge.type ?? "CALLS",
      }];
    });
    return {
      root: "",
      nodes,
      edges,
      truncated: Boolean(json.nodes_truncated || json.edges_truncated),
      repository: true,
      nodesTruncated: Boolean(json.nodes_truncated),
      edgesTruncated: Boolean(json.edges_truncated),
    };
  }

  private async get<T>(
    path: string,
    params: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<T> {
    const base = this.baseUrl || (typeof location === "undefined" ? "" : location.origin);
    if (!base) throw new Error("CbmHttpSource requires baseUrl outside a browser");
    const url = new URL(path, base);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw abortError();
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          headers: { accept: "application/json" },
          signal,
        });
      } catch (cause) {
        if (signal?.aborted || attempt === 1) throw cause;
        await sleep(120, signal);
        continue;
      }
      if (response.ok) return (await response.json()) as T;
      const body = await response.text();
      const error = new Error(`cbm ${path} ${response.status}: ${body.slice(0, 300)}`);
      // A single immediate retry recovers from the common transient 5xx
      // while cbm finishes a background index refresh. 4xx is final.
      if (response.status < 500 || attempt === 1) throw error;
      await sleep(120, signal);
    }
    throw new Error(`cbm ${path}: request failed`);
  }
}

function abortError(): Error {
  const error = new Error("cbm request aborted");
  error.name = "AbortError";
  return error;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function mapNode(node: CbmNode): SymbolNode {
  return {
    id: node.id,
    label: node.label ?? "Unknown",
    name: node.name ?? "?",
    qualifiedName: node.qualified_name ?? "?",
    filePath: node.file_path,
    startLine: node.start_line,
    startColumn: node.start_column,
    endLine: node.end_line,
    docstring: node.docstring,
    isEntry: node.is_entry,
    isTest: node.is_test,
    isExported: node.is_exported,
  };
}

function mapConnection(row: CbmConnection): SymbolConnection {
  return {
    id: row.id,
    type: row.type ?? "CALLS",
    label: row.label ?? "Unknown",
    name: row.name ?? "?",
    qualifiedName: row.qualified_name ?? "?",
    filePath: row.file_path,
    startLine: row.start_line,
    startColumn: row.start_column,
  };
}
