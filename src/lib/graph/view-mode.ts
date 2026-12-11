/**
 * Lock/unlock state machine.
 *
 * `unlock` follows the active node (the old focus mode). With no active node
 * it shows the loaded graph as-is; loading with an empty entry is the root
 * repository, so "full" is not a third mode.
 *
 * `lock` anchors the graph at one node: selecting another node updates details
 * and highlighting but keeps the anchored graph.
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

export function initialViewMode(focused = false): ViewModeState {
  return { mode: "unlock", focusArmed: focused };
}

export function isLocked(state: ViewModeState): boolean {
  return state.mode === "lock";
}

/** Lock needs a node to anchor; the root overview itself has no anchor yet. */
export function canLock(state: ViewModeState, activeId: string): boolean {
  return Boolean(activeId || state.lockAnchorId);
}

export function anchorForLock(state: ViewModeState, activeId: string): string | undefined {
  return activeId || state.lockAnchorId;
}

/**
 * Switch between the two modes. Lock is deferred only in the sense that it
 * requires an active node; unlock immediately follows the active selection.
 */
export function setViewMode(state: ViewModeState, next: ViewMode, activeId = ""): ViewModeState {
  if (next === state.mode) return state;
  if (next === "lock") {
    const anchor = anchorForLock(state, activeId);
    if (!anchor) return state;
    return { mode: "lock", focusArmed: false, lockAnchorId: anchor };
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
