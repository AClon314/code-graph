import {
  layoutGraphView,
  type GraphLayout,
  type LayoutAlgorithm,
  type LayoutDirection,
} from "./layout";
import { shortQualifiedName } from "./node-subtitle";
import { kindClass, pointList } from "./markup";
import {
  edgeDirection,
  edgeRelation,
  edgeRelationshipClass,
  nodeRelation,
  nodeRelationshipClass,
  type SelectionRelation,
} from "./selection";
import type { GraphViewData, GraphViewNode } from "./types";

export interface SvgOptions {
  direction?: LayoutDirection;
  algorithm?: LayoutAlgorithm;
  /** Use an already computed layout (the live GraphView case). */
  layout?: GraphLayout;
  project?: string;
  selection?: SelectionRelation | null;
  selectedId?: string;
  selectedEdgeId?: string;
  /** Custom HTML renderer; standard nodes stay rect + text. */
  nodeHtml?: (node: GraphViewNode) => string;
  /** The live snapshot lets svgMarkup add the computed theme variables. */
  includeStyle?: boolean;
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

export const GRAPH_SVG_RULES = `
.graph-svg { background: var(--graph-bg, #ffffff); }
.has-search-hits .code-graph-node:not(.is-search-hit) { opacity: var(--cg-search-dim-opacity, .35); }
.code-graph-edge { fill: none; stroke: var(--edge, #888888); stroke-width: var(--cg-edge-width, 1.5px); stroke-linecap: round; stroke-linejoin: round; }
.orchgraph-arrow { fill: var(--edge, #888888); }
.orchgraph-arrow.is-selected, .orchgraph-arrow.is-direct { fill: var(--cg-selection, var(--accent, #176b5a)); }
.orchgraph-edge-dot { fill: var(--cg-selection, var(--accent, #176b5a)); }
.code-graph-node-card { fill: var(--node-bg, #ffffff); stroke: var(--node-line, #999999); stroke-width: 1.25; rx: var(--cg-node-radius, 10px); }
.code-graph-node-glow { fill: var(--cg-selection-glow, var(--cg-selection, var(--accent, #176b5a))); opacity: var(--cg-selection-glow-opacity, .55); filter: blur(var(--cg-selection-glow-blur, 7px)); }
.code-graph-node-kind { fill: var(--muted, #666666); font: 600 var(--cg-node-kind-size, 10px) var(--font-code, ui-monospace, monospace); letter-spacing: .04em; text-transform: uppercase; }
.code-graph-node-label { fill: var(--text, #111111); font: 600 var(--cg-node-label-size, 15px) var(--font-code, ui-monospace, monospace); }
.code-graph-node-detail { fill: var(--muted, #666666); font: var(--cg-node-detail-size, 11px) var(--font-code, ui-monospace, monospace); }
.orchgraph-node-state { fill: var(--muted, #666666); font: 700 var(--cg-node-state-size, 13px) var(--font-code, ui-monospace, monospace); }
.orchgraph-edge-label { fill: var(--muted, #666666); font: var(--cg-edge-label-size, 11px) var(--font-code, ui-monospace, monospace); text-anchor: middle; }
.code-graph-node.is-search-hit .code-graph-node-card { stroke: var(--hit, #c98a00); stroke-width: 2; }
.code-graph-node.is-selected .code-graph-node-card { stroke: var(--cg-selection, var(--accent, #176b5a)); stroke-width: var(--cg-edge-strong-width, 2.5px); }
.code-graph-node.is-unrelated { opacity: var(--cg-unrelated-opacity, .2); }
.code-graph-node.is-selected .code-graph-node-card { fill: var(--cg-active-bg, var(--cg-selection, var(--accent, #176b5a))); }
.code-graph-node.is-selected .code-graph-node-kind, .code-graph-node.is-selected .code-graph-node-label, .code-graph-node.is-selected .code-graph-node-detail { fill: var(--cg-active-fg, #ffffff); }
.code-graph-node.is-direct .code-graph-node-card { fill: var(--cg-direct-bg, #111111); stroke: var(--cg-direct-fg, #ffffff); }
.code-graph-node.is-direct .code-graph-node-kind, .code-graph-node.is-direct .code-graph-node-label, .code-graph-node.is-direct .code-graph-node-detail { fill: var(--cg-direct-fg, #ffffff); }
.code-graph-edge.is-direct { stroke: var(--cg-selection, var(--accent, #176b5a)); stroke-width: var(--cg-edge-direct-width, 2.2px); opacity: 1; }
.code-graph-edge.is-unrelated { opacity: var(--cg-unrelated-opacity, .2); }
.code-graph-edge.is-selected { stroke: var(--cg-selection, var(--accent, #176b5a)); stroke-width: var(--cg-edge-strong-width, 2.5px); stroke-dasharray: 6 4; opacity: 1; }
.code-graph-node-html { box-sizing: border-box; width: 100%; height: 100%; padding: 0.4125lh 0.6ch; overflow: hidden; color: var(--text, #111111); font-family: var(--font-code, ui-monospace, monospace); }
.code-graph-node-html .node-card { position: relative; display: flex; flex-direction: column; justify-content: center; height: 100%; gap: 0.075lh; }
.code-graph-node-html .node-card-kind { position: absolute; top: 0; right: 0; color: var(--muted, #666666); font-size: var(--cg-node-kind-size, 10px); font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
.code-graph-node-html .node-card-name { overflow: hidden; color: var(--text, #111111); font-size: var(--cg-node-label-size, 15px); font-weight: 600; line-height: 1.15; text-overflow: ellipsis; white-space: nowrap; }
.code-graph-node-html .node-card-path { overflow: hidden; color: var(--muted, #666666); font-size: var(--cg-node-detail-size, 9.5px); line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
.code-graph-folder-box { fill: color-mix(in srgb, var(--panel, #ffffff) 55%, transparent); stroke: var(--line, #d0d0d0); stroke-width: 1; stroke-dasharray: 5 4; }
.code-graph-folder-label { fill: var(--muted, #666666); font: 600 var(--cg-folder-label-size, 12px) var(--font-code, ui-monospace, monospace); }
.code-graph-folder-count { fill: var(--muted, #666666); font: var(--cg-node-detail-size, 11px) var(--font-code, ui-monospace, monospace); }
`.trim();

export const SVG_THEME_VARIABLE_NAMES = [
  "--bg",
  "--panel",
  "--line",
  "--text",
  "--muted",
  "--accent",
  "--graph-bg",
  "--node-bg",
  "--node-line",
  "--edge",
  "--hit",
  "--font-code",
  "--cg-selection",
  "--cg-unrelated-opacity",
  "--cg-active-bg",
  "--cg-active-fg",
  "--cg-direct-bg",
  "--cg-direct-fg",
  "--cg-edge-direct-width",
  "--cg-edge-strong-width",
] as const;

const SVG_THEME_VALUES: Record<(typeof SVG_THEME_VARIABLE_NAMES)[number], string> = {
  "--bg": "#ffffff",
  "--panel": "#ffffff",
  "--line": "#d0d0d0",
  "--text": "#111111",
  "--muted": "#666666",
  "--accent": "#176b5a",
  "--graph-bg": "#ffffff",
  "--node-bg": "#ffffff",
  "--node-line": "#999999",
  "--edge": "#888888",
  "--hit": "#c98a00",
  "--font-code": "ui-monospace, monospace",
  "--cg-selection": "#176b5a",
  "--cg-unrelated-opacity": ".2",
  "--cg-active-bg": "#176b5a",
  "--cg-active-fg": "#ffffff",
  "--cg-direct-bg": "#111111",
  "--cg-direct-fg": "#ffffff",
  "--cg-edge-direct-width": "2.2px",
  "--cg-edge-strong-width": "2.5px",
};

export const SVG_THEME_VARIABLES = SVG_THEME_VARIABLE_NAMES.map(
  (name) => `${name}: ${SVG_THEME_VALUES[name]};`,
).join(" ");

/** Build the style block shared by the GUI download and the headless SVG CLI. */
export function graphSvgStyle(variables = SVG_THEME_VARIABLES): string {
  return `:root { color-scheme: light dark; ${variables} }
${GRAPH_SVG_RULES}`;
}

function markerMarkup(markerId: string): string {
  return `<marker id="${markerId}" markerWidth="11" markerHeight="11" refX="10" refY="5.5" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path class="orchgraph-arrow" d="M0,0 L11,5.5 L0,11 z"/></marker>
<marker id="${markerId}-selected" markerWidth="11" markerHeight="11" refX="10" refY="5.5" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path class="orchgraph-arrow is-selected" d="M0,0 L11,5.5 L0,11 z"/></marker>
<marker id="${markerId}-direct" markerWidth="11" markerHeight="11" refX="10" refY="5.5" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path class="orchgraph-arrow is-direct" d="M0,0 L11,5.5 L0,11 z"/></marker>
<marker id="${markerId}-dot" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto" markerUnits="userSpaceOnUse"><circle class="orchgraph-edge-dot" cx="4" cy="4" r="3"/></marker>`;
}

function folderMarkup(
  layout: GraphLayout,
  nodeById: Map<string, GraphViewNode>,
): string {
  return (layout.folders ?? [])
    .map((folder) => {
      const node = nodeById.get(folder.id);
      return `<g class="code-graph-folder" data-folder-id="${escapeXml(folder.id)}" data-depth="${folder.depth}">
<rect class="code-graph-folder-box" x="${folder.x}" y="${folder.y}" width="${folder.width}" height="${folder.height}" rx="14"/>
<text class="code-graph-folder-label" x="${folder.x + 14}" y="${folder.y + 23}">${escapeXml(node?.name ?? folder.id)}</text>
${node?.symbolCount ? `<text class="code-graph-folder-count" x="${folder.x + folder.width - 14}" y="${folder.y + 23}" text-anchor="end">${node.symbolCount}</text>` : ""}
</g>`;
    })
    .join("\n");
}

function nodeMarkup(
  node: GraphViewNode,
  positioned: GraphLayout["nodes"][number],
  index: number,
  project: string,
  options: SvgOptions,
): string {
  const selection = options.selection ?? null;
  const relation = selection ? nodeRelation(node.id, selection) : null;
  const directRole = relation === "direct" ? selection?.directRoles.get(node.id) : undefined;
  const selected = options.selectedId === node.id;
  const classes = [
    "orchgraph-node",
    "code-graph-node",
    `kind-${kindClass(node.label)}`,
    selected ? "is-selected" : "",
    selection ? nodeRelationshipClass(node, selection) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const title = `${node.name} — ${node.qualifiedName}`;
  const custom = options.nodeHtml?.(node);
  const body = custom
    ? `<foreignObject class="code-graph-node-foreign" x="${positioned.x}" y="${positioned.y}" width="${positioned.width}" height="${positioned.height}"><div xmlns="http://www.w3.org/1999/xhtml" class="code-graph-node-html">${custom}</div></foreignObject>`
    : `<text class="orchgraph-node-kind code-graph-node-kind" x="${positioned.x + positioned.width - 10}" y="${positioned.y + 17}" text-anchor="end">${escapeXml(node.label)}</text>
<g clip-path="url(#code-graph-clip-${index})">
<text class="orchgraph-node-label code-graph-node-label" x="${positioned.x + 12}" y="${positioned.y + 33}">${escapeXml(node.name)}</text>
<text class="orchgraph-node-detail code-graph-node-detail" x="${positioned.x + 12}" y="${positioned.y + 51}">${escapeXml(shortQualifiedName(node.qualifiedName, project))}</text>
</g>`;
  return `<g class="${classes}" data-node-id="${escapeXml(node.id)}" data-kind="${escapeXml(node.label)}"${relation ? ` data-relation="${relation}"` : ""}${relation === "active" || relation === "direct" || relation === "path" ? ` data-hop="${relation === "active" ? 0 : relation === "direct" ? 1 : 2}"` : ""}${directRole ? ` data-role="${directRole}"` : ""} role="button" aria-pressed="${selected}" aria-label="${escapeXml(`${node.name}, ${node.label}, ${node.qualifiedName}`)}">
<title>${escapeXml(title)}</title>
${selected ? `<rect class="code-graph-node-glow" x="${positioned.x}" y="${positioned.y}" width="${positioned.width}" height="${positioned.height}" rx="10" aria-hidden="true"/>` : ""}
<rect class="code-graph-node-card" x="${positioned.x}" y="${positioned.y}" width="${positioned.width}" height="${positioned.height}" rx="10"/>
${body}
</g>`;
}

/**
 * Render a snapshot from an existing layout. Kept DOM-free so the CLI and the
 * browser canvas can share the same markup.
 */
export function renderGraphLayoutSvg(
  data: GraphViewData,
  layout: GraphLayout,
  options: SvgOptions = {},
): string {
  const nodeById = new Map(data.nodes.map((node) => [node.id, node]));
  const edgeById = new Map(data.edges.map((edge) => [edge.id, edge]));
  const project = options.project ?? data.root.split(".")[0] ?? "";
  const width = Math.max(Math.ceil(layout.width), 1);
  const height = Math.max(Math.ceil(layout.height), 1);
  const markerId = "code-graph-arrow";
  const selection = options.selection ?? null;

  const clips = layout.nodes
    .map(
      (node, index) =>
        `<clipPath id="code-graph-clip-${index}"><rect x="${node.x + 9}" y="${node.y}" width="${Math.max(node.width - 18, 1)}" height="${node.height}"/></clipPath>`,
    )
    .join("\n");

  const edges = layout.edges
    .map((edge) => {
      const edgeData = edgeById.get(edge.id);
      const relation = selection ? edgeRelation(edge.id, selection) : null;
      const direction = relation === "direct" ? edgeDirection(edge, selection?.activeId ?? "") : "";
      const selected = options.selectedEdgeId === edge.id;
      const classes = [
        "orchgraph-edge",
        "code-graph-edge",
        selected ? "is-selected" : "",
        selection ? edgeRelationshipClass(edge, selection) : "",
      ]
        .filter(Boolean)
        .join(" ");
      const markerStart = relation === "direct" ? ` marker-start="url(#${markerId}-dot)"` : "";
      const markerEnd = selected
        ? `${markerId}-selected`
        : relation === "direct"
          ? `${markerId}-direct`
          : markerId;
      return `<polyline class="${classes}" data-edge-id="${escapeXml(edge.id)}" data-source="${escapeXml(edge.source)}" data-target="${escapeXml(edge.target)}"${edgeData ? ` data-type="${escapeXml(edgeData.type)}"` : ""}${relation ? ` data-relation="${relation}"` : ""}${direction ? ` data-direction="${direction}"` : ""}${selection ? ` data-related="${selection.edges.has(edge.id)}"` : ""} points="${pointList(edge.points)}"${markerStart} marker-end="url(#${markerEnd})"/>`;
    })
    .join("\n");

  const nodes = layout.nodes
    .map((positioned, index) => {
      const node = nodeById.get(positioned.id);
      return node ? nodeMarkup(node, positioned, index, project, options) : "";
    })
    .join("\n");

  const style = options.includeStyle === false ? "" : `<style>${graphSvgStyle()}</style>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" class="graph-svg code-graph-view" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeXml(`Call graph for ${data.root}: ${data.nodes.length} nodes, ${data.edges.length} edges`)}">
<title>${escapeXml(`Call graph for ${data.root}`)}</title>
<defs>
${style}
${markerMarkup(markerId)}
${clips}
</defs>
<g class="graph-viewport">
${layout.folders?.length ? `<g class="orchgraph-folders code-graph-folders">${folderMarkup(layout, nodeById)}</g>` : ""}
<g class="orchgraph-edges code-graph-edges">
${edges}
</g>
<g class="orchgraph-nodes code-graph-nodes">
${nodes}
</g>
</g>
</svg>
`;
}

/** Render the same graph view as GraphView.svelte without a DOM. */
export async function renderGraphSvg(
  data: GraphViewData,
  options: SvgOptions = {},
): Promise<string> {
  const layout =
    options.layout ??
    (await layoutGraphView(
      data,
      options.direction ?? "DOWN",
      options.algorithm ?? "layered",
    ));
  return renderGraphLayoutSvg(data, layout, options);
}
