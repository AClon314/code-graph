/**
 * Graph view controls: projection, layout/depth, labels, folder folding and
 * view-mode transitions.
 *
 * These are orchestration functions over GraphUiState, not renderer code. They
 * stay out of App.svelte so the view component only wires inputs to intent.
 * Each operation takes an explicit context, keeping the factory itself small.
 */
import type { GraphViewData } from "../graph/types";
import type { MetricOverlay } from "../graph/metrics";
import { filterGraphByLabels } from "../graph/node-kind";
import { projectGraph, type GraphGranularity, type GraphTreeBy } from "../graph/projection";
import { LAYOUT_ALGORITHMS, type LayoutAlgorithm } from "../graph/url-state";
import { isFullGraph, modeForPath, setViewMode, type ViewMode } from "../graph/view-mode";
import type { GraphUiState } from "./code-graph";
import type { ReloadGraphOptions } from "./graph-loader";
import { syncGraphUrl } from "./url-sync";

export interface ViewControlsDeps {
  state: GraphUiState;
  reloadGraph(reuseRootBundle?: boolean, options?: ReloadGraphOptions): Promise<void>;
  sourceGraph(): GraphViewData | null;
  resetNavigationPath(): void;
  resetFocus(): void;
}

export interface ViewControls {
  reproject(): void;
  changeViewMode(value: string): void;
  lockGraphAt(anchor: string): void;
  leaveLockForPath(): void;
  changeGranularity(value: string): void;
  changeTreeBy(value: string): void;
  changeNodeLabel(label: string, visible: boolean): void;
  toggleFolder(folderId: string): void;
  changeRenderer(value: string): void;
  changeOverlay(value: string): void;
  changeMdPage(value: number): void;
  changeMdPageSize(value: number | null): void;
  onCallerDepthChange(event: Event): void;
  onCalleeDepthChange(event: Event): void;
  toggleDepthSync(): void;
  changeLayout(value: string): void;
}

type Context = ViewControlsDeps;
type StateContext = Pick<Context, "state">;
type ProjectionContext = Pick<Context, "state" | "resetNavigationPath" | "resetFocus">;
type SourceContext = Pick<Context, "state" | "sourceGraph">;
type ReloadContext = Pick<Context, "state" | "reloadGraph">;
type ProjectionSourceContext = ProjectionContext & SourceContext;

export function createViewControls(deps: ViewControlsDeps): ViewControls {
  return {
    reproject: () => reproject(deps),
    changeViewMode: (value) => changeViewMode(deps, value),
    lockGraphAt: (anchor) => lockGraphAt(deps, anchor),
    leaveLockForPath: () => leaveLockForPath(deps),
    changeGranularity: (value) => changeGranularity(deps, value),
    changeTreeBy: (value) => changeTreeBy(deps, value),
    changeNodeLabel: (label, visible) => changeNodeLabel(deps, label, visible),
    toggleFolder: (folderId) => toggleFolder(deps, folderId),
    changeRenderer: (value) => changeRenderer(deps, value),
    changeOverlay: (value) => changeOverlay(deps, value),
    changeMdPage: (value) => changeMdPage(deps, value),
    changeMdPageSize: (value) => changeMdPageSize(deps, value),
    onCallerDepthChange: (event) => onDepthChange(deps, event, "callers"),
    onCalleeDepthChange: (event) => onDepthChange(deps, event, "callees"),
    toggleDepthSync: () => toggleDepthSync(deps),
    changeLayout: (value) => changeLayout(deps, value),
  };
}

function resetProjectionSelection({ state, resetNavigationPath, resetFocus }: ProjectionContext): void {
  state.current.selection.id = "";
  state.current.selection.node = null;
  state.current.detail.symbol = null;
  state.current.detail.error = "";
  resetNavigationPath();
  resetFocus();
}

function resetProjectionState(context: ProjectionContext): void {
  resetProjectionSelection(context);
  context.state.current.view.mode = "lock";
  context.state.current.view.focusArmed = false;
  context.state.current.view.lockAnchorId = undefined;
}

function reproject({ state, sourceGraph }: SourceContext): void {
  const source = sourceGraph();
  if (!source) return;
  const filtered = filterGraphByLabels(source, new Set(state.current.view.hiddenLabels));
  const projected = projectGraph(
    filtered,
    {
      granularity: state.current.view.granularity,
      treeBy: state.current.view.treeBy,
    },
    state.setup.project,
  );
  if (projected.fileLevel || projected.compound) {
    state.current.view.renderer = "d3";
  }
  state.current.graph = projected;
}

function lockGraphAt({ state, reloadGraph }: ReloadContext, anchor: string): void {
  // Do not overwrite the user's depth controls: the initial lock load is
  // explicitly unbounded, while the status bar keeps its depth memory.
  if (state.current.graph?.repository) return;
  void reloadGraph(false, { root: anchor, unbounded: true, direction: "both" });
}

function changeViewMode({ state, reloadGraph }: ReloadContext, value: string): void {
  if (value !== "unlock" && value !== "lock") return;
  const next = setViewMode(state.current.view, value as ViewMode, state.current.selection.id);
  if (next === state.current.view) return;
  const enteringLock = next.mode === "lock" && state.current.view.mode !== "lock";
  const currentRoot = state.current.graph?.root ?? "";
  const full = isFullGraph(state.current.graph) && !state.setup.entry.trim();
  // Locking a full repository/overview pins the full graph. A lock anchor is
  // meaningful only for a local graph, where it keeps the loaded region.
  const lockAnchorId = full ? undefined : next.lockAnchorId;
  state.current.view.mode = next.mode;
  state.current.view.focusArmed = next.focusArmed;
  state.current.view.lockAnchorId = lockAnchorId;
  // Toggling lock only changes who owns re-rooting. If the computed lock node
  // is already the loaded graph root, keep the graph and its camera/cache.
  if (enteringLock && lockAnchorId && lockAnchorId !== currentRoot) {
    lockGraphAt({ state, reloadGraph }, lockAnchorId);
  }
  syncGraphUrl(state);
}

function leaveLockForPath({ state }: StateContext): void {
  if (state.current.view.mode !== "lock") return;
  const mode = modeForPath({
    nodeExists: Boolean(state.setup.entry.trim()),
    projectExists: true,
  });
  if (!mode) return;
  state.current.view.mode = mode;
  state.current.view.focusArmed = mode === "unlock" && Boolean(state.setup.entry.trim());
  state.current.view.lockAnchorId = undefined;
  syncGraphUrl(state);
}

function changeGranularity(context: ProjectionSourceContext & ReloadContext, value: string): void {
  const { state, sourceGraph } = context;
  if (value !== "symbol" && value !== "file") return;
  if (state.current.view.granularity === value) return;
  state.current.view.granularity = value as GraphGranularity;
  resetProjectionState(context);
  reproject(context);
  if (value === "file") {
    state.current.view.renderer = "d3";
    if (sourceGraph()?.repository) {
      state.setup.entry = "";
      state.setup.path = state.setup.project
        ? `${state.setup.project}//`
        : state.setup.workspaceRoot;
    }
  }
  syncGraphUrl(state);
}

function changeTreeBy(context: ProjectionSourceContext & ReloadContext, value: string): void {
  const { state } = context;
  if (value !== "none" && value !== "directory") return;
  if (state.current.view.treeBy === value) return;
  state.current.view.treeBy = value as GraphTreeBy;
  resetProjectionState(context);
  reproject(context);
  if (value === "directory") {
    state.current.view.renderer = "d3";
    if (state.current.view.layout === "grid") {
      state.current.view.layout = "layered";
    }
  }
  syncGraphUrl(state);
}

function changeNodeLabel(
  context: ProjectionSourceContext & ReloadContext,
  label: string,
  visible: boolean,
): void {
  const { state } = context;
  const hidden = new Set(state.current.view.hiddenLabels);
  if (visible) hidden.delete(label);
  else hidden.add(label);
  state.current.view.hiddenLabels = [...hidden].sort();
  // Hiding a label changes graph membership, not the view mode or the other
  // controls. Keep depth/layout/overlay and the path input intact; only the
  // selection and its detail bundle are invalid after the filter changes.
  resetProjectionSelection(context);
  reproject(context);
  syncGraphUrl(state);
}

function toggleFolder({ state }: StateContext, folderId: string): void {
  const current = state.current.view.collapsedFolders;
  state.current.view.collapsedFolders = current.includes(folderId)
    ? current.filter((id) => id !== folderId)
    : [...current, folderId];
}

function changeRenderer({ state }: StateContext, value: string): void {
  if (value !== "d3" && value !== "orchgraph") return;
  state.current.view.renderer = value;
  syncGraphUrl(state);
}

function changeOverlay({ state }: StateContext, value: string): void {
  if (
    value !== "none" &&
    value !== "traffic" &&
    value !== "fragility" &&
    value !== "risk" &&
    value !== "balance"
  ) {
    return;
  }
  state.current.view.overlay = value as MetricOverlay;
  state.current.ui.mdPage = 1;
}

function changeMdPage({ state }: StateContext, value: number): void {
  state.current.ui.mdPage = Math.max(1, Math.floor(value));
}

function changeMdPageSize({ state }: StateContext, value: number | null): void {
  state.current.ui.mdPageSize = value;
  state.current.ui.mdPage = 1;
}

function onDepthChange(
  { state, reloadGraph }: ReloadContext,
  event: Event,
  side: "callers" | "callees",
): void {
  const input = event.currentTarget as HTMLInputElement;
  const view = state.current.view;
  const current = side === "callers" ? view.depthCallers : view.depthCallees;
  const reset = (): void => {
    input.value = current === null ? "" : String(current);
  };
  if (input.validity.badInput) {
    reset();
    return;
  }
  const text = input.value.trim();
  const next = text ? Number(text) : null;
  if (next !== null && (!Number.isInteger(next) || next < 1)) {
    reset();
    return;
  }
  const changed = view.depthSync
    ? view.depthCallers !== next || view.depthCallees !== next
    : (side === "callers" ? view.depthCallers : view.depthCallees) !== next;
  if (view.depthSync) {
    view.depthCallers = next;
    view.depthCallees = next;
  } else if (side === "callers") {
    view.depthCallers = next;
  } else {
    view.depthCallees = next;
  }
  syncGraphUrl(state);
  if (changed) void reloadGraph();
}

function toggleDepthSync({ state, reloadGraph }: ReloadContext): void {
  const view = state.current.view;
  const next = !view.depthSync;
  let changed = false;
  if (next) {
    const value = view.depthCallers ?? view.depthCallees;
    changed = view.depthCallers !== value || view.depthCallees !== value;
    view.depthCallers = value;
    view.depthCallees = value;
  }
  view.depthSync = next;
  syncGraphUrl(state);
  if (changed) void reloadGraph();
}

function changeLayout({ state }: StateContext, value: string): void {
  if (!(LAYOUT_ALGORITHMS as readonly string[]).includes(value)) return;
  state.current.view.layout = value as LayoutAlgorithm;
  syncGraphUrl(state);
}
