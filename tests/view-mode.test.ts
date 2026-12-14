import { describe, expect, test } from "bun:test";

import {
  activateViewNode,
  anchorForLock,
  graphRootForMode,
  initialViewMode,
  isFullGraph,
  isLockPending,
  modeForPath,
  setViewMode,
  type ViewModeState,
} from "../src/lib/graph/view-mode";

const unlocked = (focusArmed = true): ViewModeState => ({ mode: "unlock", focusArmed });

describe("lock/unlock view mode", () => {
  test("the default view is a pending lock", () => {
    expect(initialViewMode()).toEqual({ mode: "lock", focusArmed: false });
    expect(isLockPending(initialViewMode())).toBe(true);
  });

  test("lock is always available and can wait for its anchor", () => {
    const unlock = unlocked();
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
    const locked = setViewMode(unlocked(), "lock", "a");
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
    const unlockedState = unlocked(false);
    expect(activateViewNode(unlockedState, "a")).toEqual({
      mode: "unlock",
      focusArmed: true,
    });
    const locked = setViewMode(unlocked(), "lock", "a");
    expect(activateViewNode(locked, "b")).toEqual(locked);
  });

  test("graph root follows the lock anchor or the armed selection", () => {
    const locked = setViewMode(unlocked(), "lock", "a");
    expect(graphRootForMode(locked, "b")).toBe("a");
    expect(graphRootForMode(unlocked(false), "b")).toBeNull();
    expect(graphRootForMode(unlocked(), "b")).toBe("b");
  });

  test("any valid project path leaves lock for unlock", () => {
    expect(modeForPath({ nodeExists: true, projectExists: true })).toBe("unlock");
    expect(modeForPath({ nodeExists: false, projectExists: true })).toBe("unlock");
    expect(modeForPath({ nodeExists: false, projectExists: false })).toBeNull();
  });
});

test("a repository or roots overview is the full graph", () => {
  expect(isFullGraph({ root: "p.a" })).toBe(false);
  expect(isFullGraph({ root: "p.a", repository: true })).toBe(true);
  expect(isFullGraph({ root: "" })).toBe(true);
  expect(isFullGraph(null)).toBe(false);
});
