/**
 * Runtime-scoped UI preferences.
 *
 * This is intentionally separate from the URL: the address bar is the
 * shareable path, while panel visibility, layout choices and copy modes are
 * remembered by the host (localStorage, VS Code webview state, Fresh file).
 */
import type { ExtensionApi, GraphBackend } from "../../extension/api";
import type { CopyMode, DetailMode, SaveMode } from "../ai-context";
import type { NeighborhoodDirection } from "../graph/neighborhood";
import type { GraphRenderer, LayoutAlgorithm, SourceKind } from "../graph/url-state";
import type { GraphProjection } from "../graph/projection";
import type { ViewMode } from "../graph/view-mode";
import type { GraphUiState } from "./code-graph";

export const UI_STATE_STORAGE_KEY = "ui-state";
export const UI_STATE_VERSION = 1;

export interface PersistedUiState {
  version: 1;
  source: SourceKind;
  backend: GraphBackend;
  project: string;
  path: string;
  view: {
    depth: number | null;
    direction: NeighborhoodDirection;
    layout: LayoutAlgorithm;
    renderer: GraphRenderer;
    projection: GraphProjection;
    collapsedFolders: string[];
    /** Lock is runtime-only; storage always receives full or focus. */
    mode: ViewMode;
  };
  ui: {
    setupOpen: boolean;
    inspectorOpen: boolean;
    searchOpen: boolean;
    copyMode: CopyMode;
    saveMode: SaveMode;
    detailMode: DetailMode;
  };
}

const SOURCES: readonly SourceKind[] = ["computed", "cbm"];
const BACKENDS: readonly GraphBackend[] = ["cbm", "scip"];
const DIRECTIONS: readonly NeighborhoodDirection[] = ["both", "callers", "callees"];
const LAYOUTS: readonly LayoutAlgorithm[] = ["layered", "force"];
const RENDERERS: readonly GraphRenderer[] = ["d3", "orchgraph"];
const PROJECTIONS: readonly GraphProjection[] = ["symbol", "file"];
const VIEW_MODES: readonly ViewMode[] = ["full", "focus"];
const COPY_MODES: readonly CopyMode[] = ["svg", "absolute", "relative", "markdown", "json"];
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
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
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
    source: state.setup.source,
    backend: state.setup.backend,
    project: state.setup.project,
    path: state.setup.path,
    view: {
      depth: state.current.view.depth,
      direction: state.current.view.direction,
      layout: state.current.view.layout,
      renderer: state.current.view.renderer,
      projection: state.current.view.projection,
      collapsedFolders: state.current.view.collapsedFolders,
      mode: state.current.view.mode === "lock" ? "focus" : state.current.view.mode,
    },
    ui: {
      setupOpen: state.current.ui.setupOpen,
      inspectorOpen: state.current.ui.inspectorOpen,
      searchOpen: state.current.ui.searchOpen,
      copyMode: state.current.ui.copyMode,
      saveMode: state.current.ui.saveMode,
      detailMode: state.current.ui.detailMode,
    },
  };
}

/** Validate unknown host storage without letting a stale schema break startup. */
export function parseUiState(value: unknown): PersistedUiState | null {
  if (!isRecord(value) || value.version !== UI_STATE_VERSION) return null;
  const setup = isRecord(value.setup) ? value.setup : value;
  const view = isRecord(value.view) ? value.view : {};
  const ui = isRecord(value.ui) ? value.ui : {};
  return {
    version: UI_STATE_VERSION,
    source: oneOf(setup.source, SOURCES, "computed"),
    backend: oneOf(setup.backend, BACKENDS, "cbm"),
    project: text(setup.project, ""),
    path: text(setup.path, ""),
    view: {
      depth: depth(view.depth, null),
      direction: oneOf(view.direction, DIRECTIONS, "both"),
      layout: oneOf(view.layout, LAYOUTS, "layered"),
      renderer: oneOf(view.renderer, RENDERERS, "d3"),
      projection: oneOf(view.projection, PROJECTIONS, "symbol"),
      collapsedFolders: strings(view.collapsedFolders),
      mode: oneOf(
        view.mode,
        VIEW_MODES,
        bool(view.focusOnly, false) ? "focus" : "full",
      ),
    },
    ui: {
      setupOpen: bool(ui.setupOpen, false),
      inspectorOpen: bool(ui.inspectorOpen, false),
      searchOpen: bool(ui.searchOpen, false),
      copyMode: oneOf(ui.copyMode, COPY_MODES, "svg"),
      saveMode: oneOf(ui.saveMode, SAVE_MODES, "svg"),
      detailMode: oneOf(ui.detailMode, DETAIL_MODES, "raw"),
    },
  };
}

/** Apply non-path preferences; the path is resolved separately once projects/roots exist. */
export function restoreUiState(state: GraphUiState, stored: PersistedUiState): void {
  state.setup.source = stored.source;
  state.setup.backend = stored.backend;
  if (stored.project) state.setup.project = stored.project;
  state.setup.refProject = state.setup.project;
  state.current.view.mode = stored.view.mode;
  state.current.view.focusArmed = stored.view.mode === "focus";
  state.current.view.lockAnchorId = undefined;
  Object.assign(state.current.view, {
    depth: stored.view.depth,
    direction: stored.view.direction,
    layout: stored.view.layout,
    renderer: stored.view.renderer,
    projection: stored.view.projection,
    collapsedFolders: stored.view.collapsedFolders,
  });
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
