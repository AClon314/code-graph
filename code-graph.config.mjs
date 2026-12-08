// @ts-check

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
