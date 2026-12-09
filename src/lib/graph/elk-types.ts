/**
 * Minimal ELK JSON surface used by the layout adapters.
 *
 * Keeping these structural types local lets the browser WASM engine replace
 * elkjs without importing the GWT package into the web bundle.
 */
export interface ElkPoint {
  x: number;
  y: number;
}

export interface ElkLabel {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
}

export interface ElkEdgeSection {
  id: string;
  startPoint: ElkPoint;
  endPoint: ElkPoint;
  bendPoints?: ElkPoint[];
  incomingShape?: string;
  outgoingShape?: string;
}

export interface ElkExtendedEdge {
  id: string;
  sources: string[];
  targets: string[];
  sections?: ElkEdgeSection[];
  labels?: ElkLabel[];
  container?: string;
}

export interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
  edges?: ElkExtendedEdge[];
  layoutOptions?: Record<string, string>;
}

export interface LayoutEngine {
  layout(graph: ElkNode): Promise<ElkNode>;
  terminateWorker(): void;
}
