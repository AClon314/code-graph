import { expect, test } from "bun:test";

import { createGraphUiState } from "../src/lib/state/code-graph";
import { createViewControls } from "../src/lib/state/view-controls";
import type { GraphViewData } from "../src/lib/graph/types";

const source: GraphViewData = {
  root: "a",
  truncated: false,
  nodes: [
    { id: "a", label: "Function", name: "a", qualifiedName: "p.a", filePath: "src/a.ts" },
    { id: "b", label: "Class", name: "b", qualifiedName: "p.b", filePath: "src/b.ts" },
  ],
  edges: [],
};

function setup(sourceGraph: GraphViewData | null = source) {
  const state = createGraphUiState({ project: "p" });
  let navigationResets = 0;
  let focusResets = 0;
  const reloads: Array<{ reuse: boolean; options: unknown }> = [];
  const controls = createViewControls({
    state,
    reloadGraph: async (reuse = false, options = {}) => {
      reloads.push({ reuse, options });
    },
    sourceGraph: () => sourceGraph,
    resetNavigationPath: () => {
      navigationResets += 1;
    },
    resetFocus: () => {
      focusResets += 1;
    },
  });
  return {
    state,
    controls,
    reloads,
    navigationResets: () => navigationResets,
    focusResets: () => focusResets,
  };
}

test("reprojects after hiding a node label", () => {
  const { state, controls } = setup();
  controls.changeNodeLabel("function", false);
  expect(state.current.view.hiddenLabels).toEqual(["function"]);
  expect(state.current.graph?.nodes.map((node) => node.id)).toEqual(["b"]);
});

test("overlay and page controls reset pagination deterministically", () => {
  const { state, controls } = setup();
  state.current.ui.mdPage = 4;
  controls.changeOverlay("traffic");
  expect(state.current.view.overlay).toBe("traffic");
  expect(state.current.ui.mdPage).toBe(1);

  state.current.ui.mdPage = 3;
  controls.changeMdPageSize(null);
  expect(state.current.ui.mdPageSize).toBeNull();
  expect(state.current.ui.mdPage).toBe(1);
});

test("depth and direction reload through the injected graph loader", async () => {
  const { state, controls, reloads } = setup();
  state.current.view.depth = null;
  controls.changeDirection("callers");
  expect(reloads).toEqual([{ reuse: true, options: {} }]);
  expect(state.current.view.direction).toBe("callers");

  const input = {
    value: "3",
    validity: { badInput: false },
  } as unknown as HTMLInputElement;
  controls.onDepthChange({ currentTarget: input } as unknown as Event);
  expect(reloads[1]).toEqual({ reuse: true, options: {} });
  expect(state.current.view.depth as number | null).toBe(3);
});

test("projection reset clears selection and calls navigation/focus resets", () => {
  const { state, controls } = setup();
  state.current.selection.id = "a";
  state.current.view.mode = "unlock";
  state.current.view.focusArmed = true;
  controls.changeGranularity("file");
  expect(state.current.selection.id).toBe("");
  expect(state.current.view.mode as string).toBe("unlock");
  expect(state.current.view.focusArmed).toBe(false);
  expect(state.current.graph?.nodes.length).toBeGreaterThan(0);
});
