/**
 * GraphSource is the only contract the UI knows about.
 *
 * `CbmHttpSource` adapts codebase-memory-mcp's HTTP API; `ComputedSource` keeps the
 * shell testable without a running daemon. Keep this file free of Svelte and
 * CodeMirror imports so editors/LSP clients can share the same types later.
 *
 * The GUI/TUI neighborhood loader only needs `symbol()`, so this interface
 * deliberately exposes no other endpoints.
 */

export interface SymbolNode {
  id?: number;
  label: string;
  name: string;
  qualifiedName: string;
  filePath?: string;
  startLine?: number;
  startColumn?: number;
  endLine?: number;
  docstring?: string;
  isEntry?: boolean;
  isTest?: boolean;
  isExported?: boolean;
}

export interface SymbolConnection {
  id?: number;
  type: string;
  label: string;
  name: string;
  qualifiedName: string;
  filePath?: string;
  startLine?: number;
  startColumn?: number;
}

export interface SymbolBundle {
  node: SymbolNode;
  callers: SymbolConnection[];
  callees: SymbolConnection[];
}

export interface GraphSourceOptions {
  signal?: AbortSignal;
}

export interface GraphSource {
  symbol(
    project: string,
    ref: string,
    options?: GraphSourceOptions,
  ): Promise<SymbolBundle>;
  /** Whole-project semantic map; used by the full repository view. */
  repository?(
    project: string,
    options?: GraphSourceOptions,
  ): Promise<GraphViewData>;
}

/** File-level views and symbol neighborhoods share one renderer. */
export type GraphNodeKind = "file" | "folder" | "symbol";

export interface GraphViewNode extends Omit<SymbolNode, "id"> {
  /** Stable graph id; normally the qualified name. */
  id: string;
  /** cbm numeric node id, when available. */
  symbolId?: number;
  /** Defaults to `symbol` for historical call-graph data. */
  kind?: GraphNodeKind;
  /** Folder graph id, e.g. `folder:src/lib`. */
  parentFolder?: string;
  /** Number of symbols aggregated into a file/folder node. */
  symbolCount?: number;
}

export interface GraphViewEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  label?: string;
  /** Number of original edges represented by a rolled-up file/folder edge. */
  count?: number;
}

/** Local call graph rendered by the GUI and the TUI frame generator. */
export interface GraphViewData {
  root: string;
  nodes: GraphViewNode[];
  edges: GraphViewEdge[];
  /** True when a depth/node budget stopped BFS early. */
  truncated: boolean;
  /** Whole-project map, rendered as a compact grid instead of a rooted BFS. */
  repository?: boolean;
  /** cbm repository-map caps, kept separate from the BFS `truncated` flag. */
  nodesTruncated?: boolean;
  edgesTruncated?: boolean;
  /** True when nodes are files/folders rather than symbols. */
  fileLevel?: boolean;
  /** True when any nodes are grouped under folder containers. */
  compound?: boolean;
}
