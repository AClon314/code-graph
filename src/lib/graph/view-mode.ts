/**
 * Lock/unlock state machine.
 *
 * `lock` is the default: it anchors the graph at one node, so selecting another
 * node updates details and highlighting but keeps the anchored graph. Without
 * an anchor it is pending and waits for the first node click.
 *
 * `unlock` follows the active node (the old focus mode). With no active node
 * it shows the loaded graph as-is; loading with an empty entry is the root
 * repository, so "full" is not a third mode.
 */
export type ViewMode = "unlock" | "lock";

export interface ViewModeState {
  mode: ViewMode;
  /** True when unlock is following the active node; false shows the whole graph. */
  focusArmed: boolean;
  /** Runtime-only root captured when entering lock. */
  lockAnchorId?: string;
}

export interface PathResolution {
  nodeExists: boolean;
  projectExists: boolean;
}

/** A repository/roots overview is already the full view, so lock must not clip it. */
export function isFullGraph(graph: { root?: string; repository?: boolean } | null): boolean {
  return Boolean(graph && (graph.repository || !graph.root));
}

export function initialViewMode(): ViewModeState {
  return { mode: "lock", focusArmed: false };
}

export function isLocked(state: ViewModeState): boolean {
  return state.mode === "lock";
}

/** Lock is always selectable; a lock without an anchor waits for a node. */
export function isLockPending(state: ViewModeState): boolean {
  return state.mode === "lock" && !state.lockAnchorId;
}

export function anchorForLock(state: ViewModeState, activeId: string): string | undefined {
  return activeId || state.lockAnchorId;
}

/**
 * Switch between the two modes. Lock is always available; without an active
 * node it becomes a pending lock and the next node click supplies the anchor.
 */
export function setViewMode(state: ViewModeState, next: ViewMode, activeId = ""): ViewModeState {
  if (next === state.mode) return state;
  if (next === "lock") {
    const anchor = anchorForLock(state, activeId);
    return { mode: "lock", focusArmed: false, ...(anchor ? { lockAnchorId: anchor } : {}) };
  }
  return { mode: "unlock", focusArmed: Boolean(activeId) };
}

/** A node click while unlocked starts following that node. */
export function activateViewNode(state: ViewModeState, activeId: string): ViewModeState {
  if (state.mode === "lock" || !activeId) return state;
  return { ...state, focusArmed: true };
}

/**
 * Which id the graph loader should use for a node activation.
 *
 * `null` means "do not reload because of selection"; the caller still updates
 * details/highlight. Lock always keeps its anchor.
 */
export function graphRootForMode(state: ViewModeState, activeId: string): string | null {
  if (state.mode === "lock") return state.lockAnchorId ?? null;
  return state.focusArmed ? activeId || null : null;
}

/** Any resolvable path leaves lock for unlock. */
export function modeForPath(resolution: PathResolution): ViewMode | null {
  return resolution.projectExists ? "unlock" : null;
}
