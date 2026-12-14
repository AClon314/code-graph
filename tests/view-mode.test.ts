import { describe, expect, test } from "bun:test";

import {
  initialViewMode,
  isLocked,
  modeForPath,
  setViewMode,
  type ViewModeState,
} from "../src/lib/graph/view-mode";

const unlocked = (focusArmed = true): ViewModeState => ({ mode: "unlock", focusArmed });

describe("lock/unlock view mode", () => {
  test("lock is the default and needs no pending step", () => {
    expect(initialViewMode()).toEqual({ mode: "lock", focusArmed: false });
    expect(isLocked(initialViewMode())).toBe(true);
    expect(setViewMode(unlocked(), "lock", "a")).toEqual({
      mode: "lock",
      focusArmed: false,
      lockAnchorId: "a",
    });
    expect(setViewMode(unlocked(), "lock", "")).toEqual({
      mode: "lock",
      focusArmed: false,
    });
  });

  test("unlock follows the active node", () => {
    const locked = initialViewMode();
    expect(setViewMode(locked, "unlock", "b")).toEqual({
      mode: "unlock",
      focusArmed: true,
    });
    expect(setViewMode(locked, "unlock", "")).toEqual({
      mode: "unlock",
      focusArmed: false,
    });
  });

  test("switching to the current mode is a no-op", () => {
    const state = unlocked(false);
    expect(setViewMode(state, "unlock", "a")).toBe(state);
    const locked = initialViewMode();
    expect(setViewMode(locked, "lock", "a")).toBe(locked);
  });

  test("any valid project path leaves lock for unlock", () => {
    expect(modeForPath({ nodeExists: true, projectExists: true })).toBe("unlock");
    expect(modeForPath({ nodeExists: false, projectExists: true })).toBe("unlock");
    expect(modeForPath({ nodeExists: false, projectExists: false })).toBeNull();
  });
});
