import { describe, expect, test } from "bun:test";

import {
  activateViewNode,
  canLock,
  graphRootForMode,
  initialViewMode,
  isFocusPending,
  isLockPending,
  modeForPath,
  setViewMode,
} from "../src/lib/graph/view-mode";

describe("focus view mode", () => {
  test("migrates focusOnly-style booleans", () => {
    expect(initialViewMode(false)).toEqual({ mode: "full", focusArmed: false });
    expect(initialViewMode(true)).toEqual({ mode: "focus", focusArmed: true });
  });

  test("locks from focus immediately and from full after the next click", () => {
    const focus = initialViewMode(true);
    expect(canLock(focus, "a")).toBe(true);
    expect(setViewMode(focus, "lock", "a")).toEqual({
      mode: "lock",
      focusArmed: false,
      lockAnchorId: "a",
    });

    const pending = setViewMode(initialViewMode(false), "lock", "a");
    expect(pending).toEqual({ mode: "lock", focusArmed: false });
    expect(isLockPending(pending)).toBe(true);
    expect(activateViewNode(pending, "b")).toEqual({
      mode: "lock",
      focusArmed: false,
      lockAnchorId: "b",
    });
  });

  test("lock -> focus is pending and the next activation arms it", () => {
    const locked = setViewMode(initialViewMode(true), "lock", "a");
    const pending = setViewMode(locked, "focus", "b");
    expect(pending).toEqual({
      mode: "focus",
      focusArmed: false,
      lockAnchorId: "a",
    });
    expect(isFocusPending(pending)).toBe(true);

    const armed = activateViewNode(pending, "b");
    expect(armed.focusArmed).toBe(true);
    expect(isFocusPending(armed)).toBe(false);
    expect(setViewMode(armed, "lock", "b").lockAnchorId).toBe("b");
  });

  test("pending focus can re-lock without recalculating", () => {
    const locked = setViewMode(initialViewMode(true), "lock", "a");
    const pending = setViewMode(locked, "focus");
    expect(setViewMode(pending, "lock")).toEqual(locked);
  });

  test("graph root follows the anchor in lock/pending and the active node in focus", () => {
    const locked = setViewMode(initialViewMode(true), "lock", "a");
    expect(graphRootForMode(locked, "b")).toBe("a");

    const pending = setViewMode(locked, "focus");
    expect(graphRootForMode(pending, "b")).toBe("a");
    expect(graphRootForMode({ mode: "lock", focusArmed: false }, "b")).toBeNull();
    expect(graphRootForMode(activateViewNode(pending, "b"), "b")).toBe("b");
    expect(graphRootForMode(initialViewMode(false), "b")).toBeNull();
  });

  test("path resolution falls back from focus to full, and stays put on invalid projects", () => {
    expect(modeForPath({ nodeExists: true, projectExists: true })).toBe("focus");
    expect(modeForPath({ nodeExists: false, projectExists: true })).toBe("full");
    expect(modeForPath({ nodeExists: false, projectExists: false })).toBeNull();
  });
});
