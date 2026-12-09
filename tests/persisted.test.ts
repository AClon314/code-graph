import { describe, expect, test } from "bun:test";

import { createGraphUiState } from "../src/lib/state/code-graph";
import {
  UI_STATE_STORAGE_KEY,
  loadPersistedUiState,
  parseUiState,
  restoreUiState,
  savePersistedUiState,
  snapshotUiState,
} from "../src/lib/state/persisted";

describe("persisted UI state", () => {
  test("snapshots panel/view preferences and keeps the path", () => {
    const state = createGraphUiState();
    state.setup.source = "cbm";
    state.setup.backend = "scip";
    state.setup.path = "p//src/a.ts#Fn";
    state.current.view.depth = 3;
    state.current.view.layout = "force";
    state.current.ui.setupOpen = true;
    state.current.ui.copyMode = "markdown";
    state.current.ui.mdPage = 2;
    state.current.ui.mdPageSize = null;

    const snapshot = snapshotUiState(state);
    expect(snapshot.path).toBe("p//src/a.ts#Fn");
    expect(snapshot.source).toBe("cbm");
    expect(snapshot.backend).toBe("scip");
    expect(snapshot.view.depth).toBe(3);
    expect(snapshot.view.granularity).toBe("symbol");
    expect(snapshot.view.treeBy).toBe("none");
    expect(snapshot.view.collapsedFolders).toEqual([]);
    expect(snapshot.ui.setupOpen).toBe(true);
    expect(snapshot.ui.copyMode).toBe("markdown");
    expect(snapshot.ui.mdPage).toBe(2);
    expect(snapshot.ui.mdPageSize).toBeNull();
  });

  test("invalid fields fall back instead of breaking startup", () => {
    const parsed = parseUiState({
      version: 1,
      setup: { source: "wat", backend: "nope", path: null },
      view: { depth: 0, layout: "radial", direction: "sideways", renderer: "canvas" },
      ui: { setupOpen: "yes", copyMode: "pdf" },
    });
    expect(parsed?.view.mode).toBe("full");
    expect(parsed?.view.depth).toBeNull();
    expect(parsed?.view.layout).toBe("layered");
    expect(parsed?.ui.setupOpen).toBe(false);
    expect(parsed?.ui.copyMode).toBe("svg");
    expect(parseUiState({ version: 0 })).toBeNull();
  });

  test("restores view/ui but leaves path resolution to the state bridge", () => {
    const state = createGraphUiState();
    state.setup.path = "demo//old.ts#Old";
    restoreUiState(state, {
      version: 1,
      path: "p//src/a.ts#Fn",
      source: "cbm",
      backend: "scip",
      view: {
        depth: 2,
        direction: "callers",
        layout: "force",
        renderer: "orchgraph",
        granularity: "file",
        treeBy: "directory",
        hiddenLabels: [],
        collapsedFolders: ["folder:src"],
        overlay: "fragility",
        mode: "focus",
      },
      ui: {
        setupOpen: true,
        inspectorOpen: true,
        searchOpen: true,
        dotPrefix: true,
        copyMode: "markdown",
        saveMode: "svg",
        detailMode: "preview",
        mdPage: 3,
        mdPageSize: null,
      },
    });
    expect(state.setup.source).toBe("cbm");
    expect(state.setup.backend).toBe("scip");
    expect(state.setup.project).toBe("demo");
    expect(state.setup.path).toBe("demo//old.ts#Old");
    expect(state.current.view.direction).toBe("callers");
    expect(state.current.view.granularity).toBe("file");
    expect(state.current.view.treeBy).toBe("directory");
    expect(state.current.view.collapsedFolders).toEqual(["folder:src"]);
    expect(state.current.view.mode).toBe("focus");
    expect(state.current.view.overlay).toBe("fragility");
    expect(state.current.view.focusArmed).toBe(true);
    expect(state.current.ui.detailMode).toBe("preview");
    expect(state.current.ui.mdPage).toBe(3);
    expect(state.current.ui.mdPageSize).toBeNull();
  });

  test("migrates the old focusOnly boolean to a view mode", () => {
    const parsed = parseUiState({
      version: 1,
      setup: { source: "computed", backend: "cbm", path: "p//a.ts#A" },
      view: { focusOnly: true },
      ui: {},
    });
    expect(parsed?.view.mode).toBe("focus");
  });

  test("migrates the old projection/treeBy values", () => {
    const legacy = parseUiState({
      version: 1,
      view: { treeBy: "file" },
    });
    expect(legacy?.view.granularity).toBe("file");
    expect(legacy?.view.treeBy).toBe("directory");

    const older = parseUiState({
      version: 1,
      view: { projection: "symbol" },
    });
    expect(older?.view.granularity).toBe("symbol");
    expect(older?.view.treeBy).toBe("none");
  });

  test("uses the host storage adapter for load/save", async () => {
    let written: unknown;
    const state = createGraphUiState();
    state.setup.path = "demo//src/features.ts#useAlias";
    await savePersistedUiState(
      {
        async writeStorage(key, value) {
          expect(key).toBe(UI_STATE_STORAGE_KEY);
          written = value;
        },
      },
      state,
    );
    const loaded = await loadPersistedUiState({
      async readStorage(key) {
        expect(key).toBe(UI_STATE_STORAGE_KEY);
        return written;
      },
    });
    expect(loaded?.path).toBe("demo//src/features.ts#useAlias");
  });
});
