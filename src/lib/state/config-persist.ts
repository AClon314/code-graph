/** JSONC-backed graph/UI preferences; session state stays elsewhere. */
import type { ProjectConfig } from "../config";
import type { ConfigPatch } from "../config-write";
import type { GraphUiState } from "./code-graph";

export function configPatchForState(state: GraphUiState): ConfigPatch {
  const view = state.current.view;
  const ui = state.current.ui;
  return {
    graph: {
      // `undefined` removes the key. Asymmetric depths stay in UI storage.
      depth:
        view.depthSync && view.depthCallers === view.depthCallees
          ? (view.depthCallers ?? undefined)
          : undefined,
      direction: view.direction,
      layout: view.layout,
      renderer: view.renderer,
      granularity: view.granularity,
      treeBy: view.treeBy,
    },
    labels: {
      hide: [...view.hiddenLabels],
      includeUnknown: true,
    },
    ui: {
      copyMode: ui.copyMode,
      saveMode: ui.saveMode,
      detailMode: ui.detailMode,
    },
  };
}

/** Apply only keys present in JSONC; storage/session remains the fallback. */
const DIRECTIONS = ["both", "callers", "callees"] as const;
const LAYOUTS = ["layered", "force", "grid"] as const;
const RENDERERS = ["d3", "orchgraph"] as const;
const GRANULARITIES = ["symbol", "file"] as const;
const TREE_BYS = ["none", "directory"] as const;
const COPY_MODES = ["svg", "absolute", "relative", "markdown"] as const;
const SAVE_MODES = ["svg"] as const;
const DETAIL_MODES = ["raw", "preview", "json"] as const;

function allowed<T extends string>(value: string | undefined, values: readonly T[]): value is T {
  return value !== undefined && (values as readonly string[]).includes(value);
}

export function applyConfiguredView(state: GraphUiState, config: ProjectConfig): void {
  const graph = config.graph;
  if (graph) {
    if (typeof graph.depth === "number" && Number.isInteger(graph.depth) && graph.depth > 0) {
      state.current.view.depthCallers = graph.depth;
      state.current.view.depthCallees = graph.depth;
      state.current.view.depthSync = true;
    }
    if (allowed(graph.direction, DIRECTIONS)) state.current.view.direction = graph.direction;
    if (allowed(graph.layout, LAYOUTS)) state.current.view.layout = graph.layout;
    if (allowed(graph.renderer, RENDERERS)) state.current.view.renderer = graph.renderer;
    if (allowed(graph.granularity, GRANULARITIES)) {
      state.current.view.granularity = graph.granularity;
    }
    if (allowed(graph.treeBy, TREE_BYS)) state.current.view.treeBy = graph.treeBy;
    if (state.current.view.treeBy === "directory" && state.current.view.layout === "grid") {
      state.current.view.layout = "layered";
    }
  }
  const ui = config.ui;
  if (ui) {
    if (allowed(ui.copyMode, COPY_MODES)) state.current.ui.copyMode = ui.copyMode;
    if (allowed(ui.saveMode, SAVE_MODES)) state.current.ui.saveMode = ui.saveMode;
    if (allowed(ui.detailMode, DETAIL_MODES)) state.current.ui.detailMode = ui.detailMode;
  }
}
