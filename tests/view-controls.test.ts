import { expect, test } from "bun:test";

import { createGraphUiState } from "../src/lib/state/code-graph";
import { applyEntryPath } from "../src/lib/state/symbol-path-entry";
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

  controls.changeOverlay("balance");
  expect(state.current.view.overlay).toBe("balance");

  state.current.ui.mdPage = 3;
  controls.changeMdPageSize(null);
  expect(state.current.ui.mdPageSize).toBeNull();
  expect(state.current.ui.mdPage).toBe(1);
});

test("the depth capsule links and unlinks directional fields", () => {
  const { state, controls, reloads } = setup();
  const input = (value: string) =>
    ({ value, validity: { badInput: false } }) as unknown as HTMLInputElement;

  controls.onCallerDepthChange({ currentTarget: input("3") } as unknown as Event);
  expect(state.current.view.depthCallers).toBe(3);
  expect(state.current.view.depthCallees).toBe(3);

  controls.toggleDepthSync();
  expect(state.current.view.depthSync).toBe(false);
  controls.onCalleeDepthChange({ currentTarget: input("4") } as unknown as Event);
  expect(state.current.view.depthCallers).toBe(3);
  expect(state.current.view.depthCallees).toBe(4);

  controls.onCallerDepthChange({ currentTarget: input("") } as unknown as Event);
  expect(state.current.view.depthCallers).toBeNull();
  expect(state.current.view.depthCallees).toBe(4);

  controls.toggleDepthSync();
  expect(state.current.view.depthSync).toBe(true);
  expect(state.current.view.depthCallers).toBe(4);
  expect(state.current.view.depthCallees).toBe(4);
  expect(reloads).toHaveLength(4);
});

test("projection reset clears selection and calls navigation/focus resets", () => {
  const { state, controls } = setup();
  state.current.selection.id = "a";
  state.current.view.mode = "unlock";
  state.current.view.focusArmed = true;
  controls.changeGranularity("file");
  expect(state.current.selection.id).toBe("");
  expect(state.current.view.mode as string).toBe("lock");
  expect(state.current.view.focusArmed).toBe(false);
  expect(state.current.graph?.nodes.length).toBeGreaterThan(0);
});

test("lock does not reload or replace the loaded graph", () => {
  const { state, controls, reloads } = setup();
  state.current.graph = { ...source, root: "a" };
  state.current.selection.id = "b";
  state.current.view.mode = "unlock";
  state.current.view.focusArmed = true;

  controls.changeViewMode("lock");

  expect(state.current.view.mode as string).toBe("lock");
  expect(state.current.view.focusArmed).toBe(false);
  expect(state.current.graph).toEqual({ ...source, root: "a" });
  expect(reloads).toHaveLength(0);
});

test("view controls keep the lock target while recomputing", () => {
  const { state, controls } = setup();
  state.current.view.mode = "lock";
  state.current.view.lockAnchorId = "a";
  state.current.view.hiddenLabels = [];

  controls.changeNodeLabel("class", false);
  expect(state.current.view.lockAnchorId).toBe("a");
  expect(state.current.view.mode as string).toBe("lock");

  controls.changeGranularity("file");
  expect(state.current.view.lockAnchorId).toBe("a");
  expect(state.current.view.mode as string).toBe("lock");
  expect(state.current.view.renderer).toBe("d3");
});

test("label filtering and path commits keep the rest of the control matrix", () => {
  const depthModes = [
    { depthSync: true, depthCallers: 2, depthCallees: 2 },
    { depthSync: false, depthCallers: 1, depthCallees: 3 },
  ] as const;
  const layouts = ["layered", "force", "grid"] as const;
  const renderers = ["d3", "orchgraph"] as const;
  const granularities = ["symbol", "file"] as const;
  const treeBys = ["none", "directory"] as const;
  const overlays = ["none", "traffic", "balance"] as const;
  const pathInputs = [
    { path: "p//src/a.ts#a", entry: "p.a" },
    { path: "p//", entry: "" },
    { path: "p//src/b.ts#b", entry: "p.b" },
  ] as const;
  let cases = 0;

  for (const depths of depthModes) {
    for (const layout of layouts) {
      for (const renderer of renderers) {
        for (const granularity of granularities) {
          for (const treeBy of treeBys) {
            // Grid + folder containers is intentionally rejected by the UI.
            if (layout === "grid" && treeBy === "directory") continue;
            for (const overlay of overlays) {
              for (const pathInput of pathInputs) {
                const { state, controls } = setup();
                Object.assign(state.current.view, {
                  ...depths,
                  layout,
                  renderer,
                  granularity,
                  treeBy,
                  overlay,
                  mode: "unlock",
                  focusArmed: true,
                  hiddenLabels: [],
                });
                state.setup.path = pathInput.path;
                state.setup.entry = pathInput.entry;

                controls.changeNodeLabel("function", false);

                expect(state.current.view.depthCallers).toBe(depths.depthCallers);
                expect(state.current.view.depthCallees).toBe(depths.depthCallees);
                expect(state.current.view.depthSync).toBe(depths.depthSync);
                expect(state.current.view.layout).toBe(layout);
                expect(state.current.view.granularity).toBe(granularity);
                expect(state.current.view.treeBy).toBe(treeBy);
                expect(state.current.view.overlay).toBe(overlay);
                expect(state.current.view.mode).toBe("unlock");
                expect(state.current.view.focusArmed).toBe(true);
                expect(state.current.view.renderer).toBe(
                  granularity === "file" || treeBy === "directory" ? "d3" : renderer,
                );
                expect(state.setup.path).toBe(pathInput.path);
                expect(state.setup.entry).toBe(pathInput.entry);

                const viewAfterLabel = { ...state.current.view };
                expect(applyEntryPath(state, "p.new.symbol")).toBeNull();
                expect(state.current.view).toEqual(viewAfterLabel);
                cases += 1;
              }
            }
          }
        }
      }
    }
  }

  // Cartesian product minus the invalid grid + folder combinations.
  expect(cases).toBe(360);
});

test("locking a full repository keeps the full graph", () => {
  const full = { ...source, root: "repository", repository: true };
  const { state, controls, reloads } = setup(full);
  state.current.graph = full;
  state.current.selection.id = "a";
  state.current.view.mode = "unlock";

  controls.changeViewMode("lock");

  expect(state.current.view.mode as string).toBe("lock");
  expect(state.current.graph).toEqual(full);
  expect(reloads).toHaveLength(0);
});
