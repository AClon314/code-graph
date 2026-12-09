import { shortFilePath, shortQualifiedName } from "./graph/node-subtitle";
import type { GraphViewData, GraphViewNode } from "./graph/types";

export const NODE_RENDERER_FILE = "code-graph.config.mjs";

/** JSON-safe context passed to both renderer functions. */
export interface NodeRenderNode extends GraphViewNode {
  shortName: string;
  fileTail: string;
}

export interface NodeRenderContext {
  node: NodeRenderNode;
  graph: {
    root: string;
    project: string;
    nodeCount: number;
    edgeCount: number;
  };
  project: string;
}

export type NodeHtmlRenderer = (context: NodeRenderContext) => string;
export type NodeTextRenderer = (context: NodeRenderContext) => string;

/**
 * Default renderer source. The workspace file is created from this string so
 * the browser, VS Code, and Fresh hosts all start from the same contract.
 */
export const DEFAULT_NODE_RENDERER = String.raw`// @ts-check

/**
 * Node context shared by the optional web/VS Code HTML renderer and the
 * Fresh text renderer. Values are JSON-safe; do not rely on DOM globals.
 *
 * @typedef {Object} NodeRenderNode
 * @property {string} id
 * @property {string} [symbolId]
 * @property {string} name
 * @property {string} label
 * @property {string} qualifiedName
 * @property {string} shortName
 * @property {string} [filePath]
 * @property {string} fileTail
 * @property {number} [startLine]
 * @property {number} [startColumn]
 * @property {number} [endLine]
 * @property {string} [docstring]
 * @property {boolean} [isEntry]
 * @property {boolean} [isTest]
 * @property {boolean} [isExported]
 */

/**
 * @typedef {Object} NodeRenderContext
 * @property {NodeRenderNode} node
 * @property {{root: string, project: string, nodeCount: number, edgeCount: number}} graph
 * @property {string} project
 */

/**
 * Plain-text renderer used by the Fresh/TUI frame.
 * @param {NodeRenderContext} context
 * @returns {string}
 */
export function renderNodeText({ node }) {
  return node.name + "\n" + (node.filePath ?? node.shortName) + ":" + (node.startLine ?? 1);
}
`;

export function buildNodeRenderContext(
  node: GraphViewNode,
  data: GraphViewData,
  project: string,
): NodeRenderContext {
  const effectiveProject = project || data.root.split(".")[0] || "";
  return {
    node: {
      ...node,
      shortName: shortQualifiedName(node.qualifiedName, effectiveProject),
      fileTail: shortFilePath(node.filePath),
    },
    graph: {
      root: data.root,
      project: effectiveProject,
      nodeCount: data.nodes.length,
      edgeCount: data.edges.length,
    },
    project: effectiveProject,
  };
}

/** Import the workspace renderer and return its HTML function, if present. */
export async function loadNodeHtmlRenderer(
  url: string,
): Promise<NodeHtmlRenderer | null> {
  if (!url) return null;
  try {
    const module = (await import(/* @vite-ignore */ url)) as {
      renderNodeHtml?: unknown;
    };
    return typeof module.renderNodeHtml === "function"
      ? (module.renderNodeHtml as NodeHtmlRenderer)
      : null;
  } catch (cause) {
    console.warn(
      `[code-graph] code-graph.config.mjs: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
    return null;
  }
}
