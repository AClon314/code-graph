/**
 * Runtime-scoped UI preferences.
 *
 * This is intentionally separate from the URL: the address bar is the
 * shareable path, while panel visibility, layout choices and copy modes are
 * remembered by the host (localStorage, VS Code webview state, Fresh file).
 */
import type { ExtensionApi, GraphBackend } from "../../extension/api";
import type { SourceKind } from "../graph/url-state";
import type { CopyMode, DetailMode, SaveMode } from "../ai-context";
import type { NeighborhoodDirection } from "../graph/neighborhood";
import type { GraphRenderer, LayoutAlgorithm } from "../graph/url-state";
import type { GraphGranularity, GraphTreeBy } from "../graph/projection";
import type { ViewMode } from "../graph/view-mode";
import type { MetricOverlay } from "../graph/metrics";
import type { GraphUiState } from "./code-graph";

export const UI_STATE_STORAGE_KEY = "ui-state";
export const UI_STATE_VERSION = 1;

export interface PersistedUiState {
  version: 1;
  path: string;
  source: SourceKind;
  backend: GraphBackend;
  view: {
    depth: number | null;
    direction: NeighborhoodDirection;
    layout: LayoutAlgorithm;
    renderer: GraphRenderer;
    granularity: GraphGranularity;
    treeBy: GraphTreeBy;
    hiddenLabels: string[];
    collapsedFolders: string[];
    /** Lock is runtime-only; storage always receives full or focus. */
    mode: ViewMode;
    overlay: MetricOverlay;
  };
  ui: {
    setupOpen: boolean;
    inspectorOpen: boolean;
    searchOpen: boolean;
    dotPrefix: boolean;
    copyMode: CopyMode;
    saveMode: SaveMode;
    detailMode: DetailMode;
    mdPage: number;
    mdPageSize: number | null;
  };
}

const DIRECTIONS: readonly NeighborhoodDirection[] = ["both", "callers", "callees"];
const LAYOUTS: readonly LayoutAlgorithm[] = ["layered", "force", "grid"];
const RENDERERS: readonly GraphRenderer[] = ["d3", "orchgraph"];
const GRANULARITIES: readonly GraphGranularity[] = ["symbol", "file"];
const TREE_BYS: readonly GraphTreeBy[] = ["none", "directory"];
const VIEW_MODES: readonly ViewMode[] = ["full", "focus"];
const METRIC_OVERLAYS: readonly MetricOverlay[] = ["none", "traffic", "fragility", "risk"];
const SOURCES: readonly SourceKind[] = ["computed", "cbm"];
const BACKENDS: readonly GraphBackend[] = ["cbm", "scip"];
const COPY_MODES: readonly CopyMode[] = ["svg", "absolute", "relative", "markdown"];
const SAVE_MODES: readonly SaveMode[] = ["svg"];
const DETAIL_MODES: readonly DetailMode[] = ["raw", "preview", "json"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function depth(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function pageNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.max(1, Math.trunc(value))
    : fallback;
}

function pageSize(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.max(1, Math.trunc(value));
  }
  return fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string"))]
    : [];
}

/** Produce the JSON-safe preference snapshot written by every host. */
export function snapshotUiState(state: GraphUiState): PersistedUiState {
  return {
    version: UI_STATE_VERSION,
    path: state.setup.path,
    source: state.setup.source,
    backend: state.setup.backend,
    view: {
      depth: state.current.view.depth,
      direction: state.current.view.direction,
      layout: state.current.view.layout,
      renderer: state.current.view.renderer,
      granularity: state.current.view.granularity,
      treeBy: state.current.view.treeBy,
      hiddenLabels: state.current.view.hiddenLabels,
      collapsedFolders: state.current.view.collapsedFolders,
      overlay: state.current.view.overlay,
      mode: state.current.view.mode === "lock" ? "focus" : state.current.view.mode,
    },
    ui: {
      setupOpen: state.current.ui.setupOpen,
      inspectorOpen: state.current.ui.inspectorOpen,
      searchOpen: state.current.ui.searchOpen,
      dotPrefix: state.current.ui.dotPrefix,
      copyMode: state.current.ui.copyMode,
      saveMode: state.current.ui.saveMode,
      detailMode: state.current.ui.detailMode,
      mdPage: state.current.ui.mdPage,
      mdPageSize: state.current.ui.mdPageSize,
    },
  };
}

function legacyGranularity(view: Record<string, unknown>): GraphGranularity | undefined {
  if (view.projection === "file" || view.treeBy === "file") return "file";
  if (view.projection === "symbol") return "symbol";
  return undefined;
}

function legacyTreeBy(view: Record<string, unknown>): GraphTreeBy | undefined {
  if (view.treeBy === "none" || view.treeBy === "directory") return view.treeBy;
  if (view.treeBy === "file" || view.projection === "file") return "directory";
  if (view.projection === "symbol") return "none";
  return undefined;
}

/** Validate unknown host storage without letting a stale schema break startup. */
export function parseUiState(value: unknown): PersistedUiState | null {
  if (!isRecord(value) || value.version !== UI_STATE_VERSION) return null;
  const setup = isRecord(value.setup) ? value.setup : value;
  const view = isRecord(value.view) ? value.view : {};
  const ui = isRecord(value.ui) ? value.ui : {};
  return {
    version: UI_STATE_VERSION,
    path: text(setup.path, ""),
    source: oneOf(value.source ?? setup.source, SOURCES, "computed"),
    backend: oneOf(value.backend ?? setup.backend, BACKENDS, "cbm"),
    view: {
      depth: depth(view.depth, null),
      direction: oneOf(view.direction, DIRECTIONS, "both"),
      layout: oneOf(view.layout, LAYOUTS, "layered"),
      renderer: oneOf(view.renderer, RENDERERS, "d3"),
      granularity: oneOf(view.granularity ?? legacyGranularity(view), GRANULARITIES, "symbol"),
      treeBy: oneOf(legacyTreeBy(view), TREE_BYS, "none"),
      hiddenLabels: strings(view.hiddenLabels),
      collapsedFolders: strings(view.collapsedFolders),
      overlay: oneOf(view.overlay, METRIC_OVERLAYS, "none"),
      mode: oneOf(view.mode, VIEW_MODES, bool(view.focusOnly, false) ? "focus" : "full"),
    },
    ui: {
      setupOpen: bool(ui.setupOpen, false),
      inspectorOpen: bool(ui.inspectorOpen, false),
      searchOpen: bool(ui.searchOpen, false),
      dotPrefix: bool(ui.dotPrefix, false),
      copyMode: oneOf(ui.copyMode, COPY_MODES, "svg"),
      saveMode: oneOf(ui.saveMode, SAVE_MODES, "svg"),
      detailMode: oneOf(ui.detailMode, DETAIL_MODES, "raw"),
      mdPage: pageNumber(ui.mdPage, 1),
      mdPageSize: pageSize(ui.mdPageSize, 20),
    },
  };
}

/** Apply non-path preferences; the path is resolved separately once projects/roots exist. */
export function restoreUiState(state: GraphUiState, stored: PersistedUiState): void {
  state.setup.source = stored.source;
  state.setup.backend = stored.backend;
  state.current.view.mode = stored.view.mode;
  state.current.view.focusArmed = stored.view.mode === "focus";
  state.current.view.lockAnchorId = undefined;
  Object.assign(state.current.view, {
    depth: stored.view.depth,
    direction: stored.view.direction,
    layout: stored.view.layout,
    renderer: stored.view.renderer,
    granularity: stored.view.granularity,
    treeBy: stored.view.treeBy,
    hiddenLabels: stored.view.hiddenLabels,
    collapsedFolders: stored.view.collapsedFolders,
    overlay: stored.view.overlay,
  });
  if (state.current.view.treeBy === "directory" && state.current.view.layout === "grid") {
    state.current.view.layout = "layered";
  }
  Object.assign(state.current.ui, stored.ui);
}

export async function loadPersistedUiState(
  api: Pick<ExtensionApi, "readStorage">,
): Promise<PersistedUiState | null> {
  try {
    return parseUiState(await api.readStorage(UI_STATE_STORAGE_KEY));
  } catch (cause) {
    console.warn("[code-graph] could not read persisted UI state", cause);
    return null;
  }
}

export async function savePersistedUiState(
  api: Pick<ExtensionApi, "writeStorage">,
  state: GraphUiState,
): Promise<void> {
  try {
    await api.writeStorage(UI_STATE_STORAGE_KEY, snapshotUiState(state));
  } catch (cause) {
    console.warn("[code-graph] could not write persisted UI state", cause);
  }
}

/** Autosave preference changes; pass a delay only for hosts that need batching. */
export function createUiStatePersistence(
  api: Pick<ExtensionApi, "writeStorage">,
  delayMs = 0,
): { save(state: GraphUiState): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest: GraphUiState | null = null;
  return {
    save(state) {
      latest = state;
      if (delayMs <= 0) {
        void savePersistedUiState(api, latest);
        return;
      }
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        if (latest) void savePersistedUiState(api, latest);
      }, delayMs);
    },
  };
}
