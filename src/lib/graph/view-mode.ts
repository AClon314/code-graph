/**
 * Lock/unlock view state.
 *
 * `lock` keeps a target: the active node at mode entry, or the whole loaded
 * graph when there is none. Selecting another node updates details and
 * highlighting but never changes that target or triggers a reload.
 *
 * `unlock` follows the active node; with no active node it shows the loaded
 * graph as-is.
 */
export type ViewMode = "unlock" | "lock";

export interface ViewModeState {
  mode: ViewMode;
  /** True when unlock is following the active node; false shows the whole graph. */
  focusArmed: boolean;
  /** Lock target; undefined means the whole loaded graph (including full). */
  lockAnchorId?: string;
}

export interface PathResolution {
  nodeExists: boolean;
  projectExists: boolean;
}

export function initialViewMode(): ViewModeState {
  return { mode: "lock", focusArmed: false };
}

export function isLocked(state: ViewModeState): boolean {
  return state.mode === "lock";
}

/** Switch modes immediately. Lock takes the active node as its target, if any. */
export function setViewMode(state: ViewModeState, next: ViewMode, activeId = ""): ViewModeState {
  if (next === state.mode) return state;
  if (next === "lock") {
    return {
      mode: "lock",
      focusArmed: false,
      ...(activeId ? { lockAnchorId: activeId } : {}),
    };
  }
  return { mode: "unlock", focusArmed: Boolean(activeId) };
}

/** Any resolvable path leaves lock for unlock. */
export function modeForPath(resolution: PathResolution): ViewMode | null {
  return resolution.projectExists ? "unlock" : null;
}
