import { describe, expect, test } from "bun:test";

import { createGraphUiState } from "../src/lib/state/code-graph";

describe("JSON-safe graph state", () => {
  test("defaults to linked empty depths and the full unlocked graph", () => {
    const state = createGraphUiState();
    expect(state.current.view.depthCallers).toBeNull();
    expect(state.current.view.depthCallees).toBeNull();
    expect(state.current.view.depthSync).toBe(true);
    expect(state.current.view.mode).toBe("unlock");
    expect(state.current.view.focusArmed).toBe(false);
  });

  test("round-trips through JSON without losing the low-frequency fields", () => {
    const state = createGraphUiState({ runtime: "webview", project: "fixture" });
    state.current.view.depthCallers = 3;
    state.current.view.depthCallees = 4;
    state.current.view.depthSync = false;
    state.current.selection.id = "pkg.main";
    state.current.graph = {
      root: "pkg.main",
      nodes: [{ id: "pkg.main", label: "Function", name: "main", qualifiedName: "pkg.main" }],
      edges: [],
      truncated: false,
    };

    const roundTrip = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(roundTrip.current.view.depthCallers).toBe(3);
    expect(roundTrip.current.view.depthCallees).toBe(4);
    expect(roundTrip.current.view.depthSync).toBe(false);
    expect(roundTrip.current.selection.id).toBe("pkg.main");
    expect(roundTrip.current.graph?.nodes[0]?.qualifiedName).toBe("pkg.main");
    expect(roundTrip.setup.project).toBe("fixture");
  });
});
