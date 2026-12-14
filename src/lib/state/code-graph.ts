/**
 * Serialisable UI state for the code graph shell.
 *
 * Keep this object free of DOM handles, D3 transforms, timers and functions:
 * every field is intentionally JSON-safe so `JSON.stringify(codeGraph)` can be
 * copied into a bug report or restored after a reload. High-frequency gesture
 * state (zoom/pan) belongs to GraphView and must not enter this object.
 */
import type { GraphBackend, Runtime } from "../../extension/api";
import type { RootCandidate } from "../graph/roots";
import type { CbmProject } from "../cbm-projects";
import type { GraphViewData, GraphViewNode, SymbolBundle } from "../graph/types";
import type { GraphGranularity, GraphTreeBy } from "../graph/projection";
import type { ViewMode } from "../graph/view-mode";
import type { MetricOverlay } from "../graph/metrics";
import type { NeighborhoodDirection } from "../graph/neighborhood";
import type { Depth, GraphRenderer, LayoutAlgorithm, SourceKind } from "../graph/url-state";
import type { SettingsFix } from "../settings-fix";
import type { LoadProgress } from "../graph/loading";
import { NODE_RENDERER_FILE } from "../node-renderer";
import type { CopyMode, DetailMode, SaveMode } from "../ai-context";

export interface SetupState {
  source: SourceKind;
  project: string;
  /** Qualified name consumed by the graph source. */
  entry: string;
  /** Editable global symbol path; defaults to the workspace root. */
  path: string;
  /** Project that produced the current entry; used to rewrite QNs. */
  refProject: string;
  backend: GraphBackend;
  cbmBaseUrl: string;
  workspaceRoot: string;
  runtime: Runtime;
  /** Workspace-relative file paths used by the Setup links. */
  configPath: string;
  cssPath: string;
  nodeRendererPath: string;
  globalConfigPath: string;
  globalCssPath: string;
  globalRendererPath: string;
  ignoredConfigPaths: string[];
  configWarnings: string[];
  roots: RootCandidate[];
  projects: string[];
  /** Indexed project metadata used to auto-select by workspace root. */
  projectRows: CbmProject[];
  loading: {
    roots: boolean;
    projects: boolean;
  };
}

export interface ViewState {
  /** How far to walk towards callers (who calls me); null is unlimited. */
  depthCallers: Depth;
  /** How far to walk towards callees (who I call); null is unlimited. */
  depthCallees: Depth;
  /** Keep the caller/callee depth fields in lockstep. */
  depthSync: boolean;
  /** Internal direction filter; the depth capsule always loads both. */
  direction: NeighborhoodDirection;
  layout: LayoutAlgorithm;
  renderer: GraphRenderer;
  /** What a leaf node represents. */
  granularity: GraphGranularity;
  /** How leaves are grouped into folder containers. */
  treeBy: GraphTreeBy;
  /** Canonical node labels the user has hidden. */
  hiddenLabels: string[];
  /** File-projection folders folded into one container. */
  collapsedFolders: string[];
  /** unlock / lock; see graph/view-mode.ts. */
  mode: ViewMode;
  /** Secondary-analysis overlay; none keeps the plain graph. */
  overlay: MetricOverlay;
  /** Unlock follows the active node; false shows the whole loaded graph. */
  focusArmed: boolean;
  /** Lock target; undefined means the whole loaded graph (including full). */
  lockAnchorId?: string;
}

export interface SelectionState {
  id: string;
  /** Selected node from the graph; cleared when the graph is replaced. */
  node: GraphViewNode | null;
}

export interface DetailState {
  symbol: SymbolBundle | null;
  loading: boolean;
  error: string;
}

export interface LoadState {
  symbol: boolean;
  graph: boolean;
  layout: boolean;
  progress: LoadProgress | null;
}

export interface UiState {
  setupOpen: boolean;
  inspectorOpen: boolean;
  /** The extra search row is opt-in; the bottom bar stays two rows by default. */
  searchOpen: boolean;
  search: string;
  /** Project config links use dot-prefixed filenames. */
  dotPrefix: boolean;
  copyMode: CopyMode;
  saveMode: SaveMode;
  detailMode: DetailMode;
  /** MDjson ranking page; pageSize null means all rows. */
  mdPage: number;
  mdPageSize: number | null;
}

export interface StatusState {
  error: string;
  errorFix: SettingsFix | null;
  graphError: string;
  graphFix: SettingsFix | null;
  jump: string;
  jumpError: string;
  copy: string;
  copyError: string;
  export: string;
  /** Setup/index/delete progress; not cleared by ordinary graph loads. */
  action: string;
}

export interface CurrentState {
  graph: GraphViewData | null;
  selection: SelectionState;
  detail: DetailState;
  view: ViewState;
  load: LoadState;
  ui: UiState;
  status: StatusState;
}

export interface GraphUiState {
  setup: SetupState;
  current: CurrentState;
}

export interface GraphUiStateInit {
  runtime?: Runtime;
  backend?: GraphBackend;
  source?: SourceKind;
  project?: string;
  entry?: string;
  path?: string;
  cbmBaseUrl?: string;
  workspaceRoot?: string;
  configPath?: string;
  cssPath?: string;
  nodeRendererPath?: string;
  globalConfigPath?: string;
  globalCssPath?: string;
  globalRendererPath?: string;
}

export function createGraphUiState(init: GraphUiStateInit = {}): GraphUiState {
  const source = init.source ?? "computed";
  const project = init.project ?? "demo";
  const entry = init.entry ?? "";
  return {
    setup: {
      source,
      project,
      entry,
      path: init.path ?? init.workspaceRoot ?? "",
      refProject: project,
      backend: init.backend ?? "cbm",
      cbmBaseUrl: init.cbmBaseUrl ?? "http://127.0.0.1:9749",
      workspaceRoot: init.workspaceRoot ?? "",
      runtime: init.runtime ?? "browser",
      configPath: init.configPath ?? "code-graph.config.jsonc",
      cssPath: init.cssPath ?? "code-graph.config.css",
      nodeRendererPath: init.nodeRendererPath ?? NODE_RENDERER_FILE,
      globalConfigPath: init.globalConfigPath ?? "",
      globalCssPath: init.globalCssPath ?? "",
      globalRendererPath: init.globalRendererPath ?? "",
      ignoredConfigPaths: [],
      configWarnings: [],
      roots: [],
      projects: [],
      projectRows: [],
      loading: { roots: false, projects: false },
    },
    current: {
      graph: null,
      selection: { id: "", node: null },
      detail: { symbol: null, loading: false, error: "" },
      // Empty depth fields mean the full reachable graph (bounded by
      // MAX_UNBOUNDED_NODES in the loader), not "no graph".
      view: {
        depthCallers: null,
        depthCallees: null,
        depthSync: true,
        direction: "both",
        layout: "layered",
        renderer: "d3",
        granularity: "symbol",
        treeBy: "none",
        hiddenLabels: [],
        collapsedFolders: [],
        // Lock is the default: exploring a selection must not re-root the
        // graph. The path bar can still leave lock for a new target.
        mode: "lock",
        overlay: "none",
        focusArmed: false,
      },
      load: { symbol: false, graph: false, layout: false, progress: null },
      ui: {
        setupOpen: false,
        inspectorOpen: false,
        searchOpen: false,
        search: "",
        dotPrefix: false,
        copyMode: "svg",
        saveMode: "svg",
        detailMode: "raw",
        mdPage: 1,
        mdPageSize: 20,
      },
      status: {
        error: "",
        errorFix: null,
        graphError: "",
        graphFix: null,
        jump: "",
        jumpError: "",
        copy: "",
        copyError: "",
        export: "",
        action: "",
      },
    },
  };
}
