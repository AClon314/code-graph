/**
 * A local GraphSource backed by one repository-map response.
 *
 * cbm's `/api/symbol` endpoint serves one symbol at a time, so a depth-2 BFS
 * with hundreds of nodes turns into hundreds of serial HTTP requests. The
 * repository map already contains all nodes and edges; this adapter lets the
 * existing neighborhood BFS run against that in-memory graph instead.
 */
import type {
  GraphSource,
  GraphViewData,
  GraphViewNode,
  SymbolBundle,
  SymbolConnection,
} from "./types";

interface EdgeEndpoint {
  node: GraphViewNode;
  type: string;
}

export class RepositoryGraphSource implements GraphSource {
  private readonly byRef = new Map<string, GraphViewNode>();
  private readonly incoming = new Map<string, EdgeEndpoint[]>();
  private readonly outgoing = new Map<string, EdgeEndpoint[]>();

  constructor(data: GraphViewData) {
    for (const node of data.nodes) {
      this.byRef.set(node.id, node);
      if (node.qualifiedName) this.byRef.set(node.qualifiedName, node);
      if (node.symbolId !== undefined) this.byRef.set(String(node.symbolId), node);
    }
    for (const edge of data.edges) {
      const source = this.byRef.get(edge.source);
      const target = this.byRef.get(edge.target);
      if (!source || !target) continue;
      const type = edge.type || "CALLS";
      const outgoing = this.outgoing.get(source.id);
      if (outgoing) outgoing.push({ node: target, type });
      else this.outgoing.set(source.id, [{ node: target, type }]);
      const incoming = this.incoming.get(target.id);
      if (incoming) incoming.push({ node: source, type });
      else this.incoming.set(target.id, [{ node: source, type }]);
    }
  }

  has(ref: string): boolean {
    return this.lookup(ref) !== undefined;
  }

  async symbol(_project: string, ref: string): Promise<SymbolBundle> {
    const node = this.lookup(ref);
    if (!node) throw new Error(`repository map: symbol not found: ${ref}`);
    return {
      node: symbolNode(node),
      callers: (this.incoming.get(node.id) ?? []).map(connection),
      callees: (this.outgoing.get(node.id) ?? []).map(connection),
    };
  }

  private lookup(ref: string): GraphViewNode | undefined {
    const direct = this.byRef.get(ref);
    if (direct) return direct;
    if (ref.startsWith("#")) return this.byRef.get(ref.slice(1));
    return undefined;
  }
}

export function repositorySource(data: GraphViewData): RepositoryGraphSource {
  return new RepositoryGraphSource(data);
}

function symbolNode(node: GraphViewNode): SymbolBundle["node"] {
  return {
    id: numericId(node),
    label: node.label,
    name: node.name,
    qualifiedName: node.qualifiedName,
    filePath: node.filePath,
    startLine: node.startLine,
    startColumn: node.startColumn,
    endLine: node.endLine,
    docstring: node.docstring,
    isEntry: node.isEntry,
    isTest: node.isTest,
    isExported: node.isExported,
  };
}

function connection(entry: EdgeEndpoint): SymbolConnection {
  const node = entry.node;
  return {
    id: numericId(node),
    type: entry.type,
    label: node.label,
    name: node.name,
    qualifiedName: node.qualifiedName,
    filePath: node.filePath,
    startLine: node.startLine,
    startColumn: node.startColumn,
  };
}

function numericId(node: GraphViewNode): number | undefined {
  if (node.symbolId !== undefined) return node.symbolId;
  const parsed = Number(node.id);
  return Number.isFinite(parsed) && String(parsed) === node.id ? parsed : undefined;
}
