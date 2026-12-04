/**
 * Focus-mode state machine.
 *
 * `lock` is an anchor, not a frozen layout snapshot: selecting another node
 * updates details/highlight but keeps the graph rooted at `lockAnchorId`.
 * Leaving lock for focus is deliberately lazy so a stray click does not
 * immediately re-layout the graph.
 */
export type ViewMode = "full" | "focus" | "lock";

export interface ViewModeState {
  mode: ViewMode;
  /** False only after lock -> focus; the next node activation arms focus. */
  focusArmed: boolean;
  /** Runtime-only root captured when entering lock. */
  lockAnchorId?: string;
}

export interface PathResolution {
  nodeExists: boolean;
  projectExists: boolean;
}

export function initialViewMode(focusOnly = false): ViewModeState {
  return {
    mode: focusOnly ? "focus" : "full",
    focusArmed: focusOnly,
  };
}

export function isFocusPending(state: ViewModeState): boolean {
  return state.mode === "focus" && !state.focusArmed;
}

/** Lock was chosen from full; the next node click becomes the anchor. */
export function isLockPending(state: ViewModeState): boolean {
  return state.mode === "lock" && !state.lockAnchorId;
}

export function canLock(state: ViewModeState, activeId: string): boolean {
  if (state.mode === "full" || state.mode === "lock") return true;
  return Boolean(activeId || state.lockAnchorId);
}

export function anchorForLock(state: ViewModeState, activeId: string): string | undefined {
  return activeId || state.lockAnchorId;
}

/**
 * Change the segmented control. Lock is only reachable from focus; a pending
 * focus can re-lock without recalculating.
 */
export function setViewMode(
  state: ViewModeState,
  next: ViewMode,
  activeId = "",
): ViewModeState {
  if (next === state.mode) return state;
  if (next === "full") return { mode: "full", focusArmed: false };
  if (next === "focus") {
    if (state.mode === "lock") {
      return { mode: "focus", focusArmed: false, lockAnchorId: state.lockAnchorId };
    }
    if (state.mode === "full") {
      return { mode: "focus", focusArmed: Boolean(activeId) };
    }
    return state;
  }
  if (state.mode === "full") {
    // Full -> lock arms a deferred anchor; the graph stays unchanged until
    // the next node activation.
    return { mode: "lock", focusArmed: false };
  }
  if (!canLock(state, activeId)) return state;
  return {
    mode: "lock",
    focusArmed: false,
    lockAnchorId: anchorForLock(state, activeId),
  };
}

/** A node click; in pending focus/lock this is the deferred trigger. */
export function activateViewNode(state: ViewModeState, activeId: string): ViewModeState {
  if (!activeId) return state;
  if (isFocusPending(state)) return { ...state, focusArmed: true };
  if (isLockPending(state)) return { ...state, lockAnchorId: activeId };
  return state;
}

/**
 * Which id the graph loader should use for a node activation.
 *
 * `null` means "do not reload because of selection"; the caller still updates
 * details/highlight. In focus-pending the anchor keeps the old graph until the
 * next activation is armed.
 */
export function graphRootForMode(
  state: ViewModeState,
  activeId: string,
): string | null {
  if (state.mode === "lock") return state.lockAnchorId ?? null;
  if (isFocusPending(state)) return state.lockAnchorId ?? null;
  if (state.mode === "focus") return activeId || null;
  return null;
}

/** `lock` exit/auto-exit fallback after resolving a new path. */
export function modeForPath(resolution: PathResolution): ViewMode | null {
  if (resolution.nodeExists) return "focus";
  if (resolution.projectExists) return "full";
  return null;
}
