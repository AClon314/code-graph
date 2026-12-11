import { describe, expect, test } from "bun:test";

import {
  activateViewNode,
  anchorForLock,
  graphRootForMode,
  initialViewMode,
  isLockPending,
  modeForPath,
  setViewMode,
} from "../src/lib/graph/view-mode";

describe("lock/unlock view mode", () => {
  test("unlock starts either full or focused on an active node", () => {
    expect(initialViewMode(false)).toEqual({ mode: "unlock", focusArmed: false });
    expect(initialViewMode(true)).toEqual({ mode: "unlock", focusArmed: true });
  });

  test("lock is always available and can wait for its anchor", () => {
    const unlock = initialViewMode(true);
    expect(anchorForLock(unlock, "a")).toBe("a");
    expect(setViewMode(unlock, "lock", "a")).toEqual({
      mode: "lock",
      focusArmed: false,
      lockAnchorId: "a",
    });

    const pending = setViewMode(unlock, "lock", "");
    expect(pending).toEqual({ mode: "lock", focusArmed: false });
    expect(isLockPending(pending)).toBe(true);
    expect(isLockPending(unlock)).toBe(false);
  });

  test("unlock follows the active node and drops the lock anchor", () => {
    const locked = setViewMode(initialViewMode(true), "lock", "a");
    expect(setViewMode(locked, "unlock", "b")).toEqual({
      mode: "unlock",
      focusArmed: true,
    });
    expect(setViewMode(locked, "unlock", "")).toEqual({
      mode: "unlock",
      focusArmed: false,
    });
  });

  test("activation arms unlock but never moves a lock anchor", () => {
    const unlocked = initialViewMode(false);
    expect(activateViewNode(unlocked, "a")).toEqual({
      mode: "unlock",
      focusArmed: true,
    });
    const locked = setViewMode(initialViewMode(true), "lock", "a");
    expect(activateViewNode(locked, "b")).toEqual(locked);
  });

  test("graph root follows the lock anchor or the armed selection", () => {
    const locked = setViewMode(initialViewMode(true), "lock", "a");
    expect(graphRootForMode(locked, "b")).toBe("a");
    expect(graphRootForMode(initialViewMode(false), "b")).toBeNull();
    expect(graphRootForMode(initialViewMode(true), "b")).toBe("b");
  });

  test("any valid project path leaves lock for unlock", () => {
    expect(modeForPath({ nodeExists: true, projectExists: true })).toBe("unlock");
    expect(modeForPath({ nodeExists: false, projectExists: true })).toBe("unlock");
    expect(modeForPath({ nodeExists: false, projectExists: false })).toBeNull();
  });
});
