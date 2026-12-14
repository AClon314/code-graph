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
    state.current.view.depthCallers = 2;
    state.current.view.depthCallees = 4;
    state.current.view.depthSync = false;
    state.current.view.layout = "force";
    state.current.ui.setupOpen = true;
    state.current.ui.copyMode = "markdown";
    state.current.ui.mdPage = 2;
    state.current.ui.mdPageSize = null;

    const snapshot = snapshotUiState(state);
    expect(snapshot.path).toBe("p//src/a.ts#Fn");
    expect(snapshot.source).toBe("cbm");
    expect(snapshot.backend).toBe("scip");
    expect(snapshot.view.depthCallers).toBe(2);
    expect(snapshot.view.depthCallees).toBe(4);
    expect(snapshot.view.depthSync).toBe(false);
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
      version: 5,
      path: null,
      source: "wat",
      backend: "nope",
      view: {
        depthCallers: 0,
        depthCallees: -1,
        depthSync: "yes",
        layout: "radial",
        direction: "sideways",
        renderer: "canvas",
      },
      ui: { setupOpen: "yes", copyMode: "pdf" },
    });
    expect(parsed?.view.mode).toBe("unlock");
    expect(parsed?.view.depthCallers).toBeNull();
    expect(parsed?.view.depthCallees).toBeNull();
    expect(parsed?.view.depthSync).toBe(true);
    expect(parsed?.view.layout).toBe("layered");
    expect(parsed?.ui.setupOpen).toBe(false);
    expect(parsed?.ui.copyMode).toBe("svg");
    expect(parseUiState({ version: 0 })).toBeNull();
    expect(parseUiState({ version: 1 })).toBeNull();
    expect(parseUiState({ version: 2 })).toBeNull();
    expect(parseUiState({ version: 3 })).toBeNull();
    expect(parseUiState({ version: 4 })).toBeNull();
  });

  test("linked depth survives storage and normalizes a stale side value", () => {
    const parsed = parseUiState({
      version: 5,
      view: { depthCallers: 2, depthCallees: 5, depthSync: true },
    });
    expect(parsed?.view.depthCallers).toBe(2);
    expect(parsed?.view.depthCallees).toBe(2);
    expect(parsed?.view.depthSync).toBe(true);

    const unlinked = parseUiState({
      version: 5,
      view: { depthCallers: 2, depthCallees: 5, depthSync: false },
    });
    expect(unlinked?.view.depthCallers).toBe(2);
    expect(unlinked?.view.depthCallees).toBe(5);
  });

  test("restores view/ui but leaves path resolution to the state bridge", () => {
    const state = createGraphUiState();
    state.setup.path = "demo//old.ts#Old";
    restoreUiState(state, {
      version: 5,
      path: "p//src/a.ts#Fn",
      source: "cbm",
      backend: "scip",
      view: {
        depthCallers: 1,
        depthCallees: 3,
        depthSync: false,
        direction: "callers",
        layout: "force",
        renderer: "orchgraph",
        granularity: "file",
        treeBy: "directory",
        hiddenLabels: [],
        collapsedFolders: ["folder:src"],
        overlay: "fragility",
        mode: "unlock",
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
    expect(state.current.view.depthCallers).toBe(1);
    expect(state.current.view.depthCallees).toBe(3);
    expect(state.current.view.depthSync).toBe(false);
    expect(state.current.view.granularity).toBe("file");
    expect(state.current.view.treeBy).toBe("directory");
    expect(state.current.view.collapsedFolders).toEqual(["folder:src"]);
    expect(state.current.view.mode as string).toBe("lock");
    expect(state.current.view.overlay).toBe("fragility");
    expect(state.current.view.focusArmed).toBe(false);
    expect(state.current.ui.detailMode).toBe("preview");
    expect(state.current.ui.mdPage).toBe(3);
    expect(state.current.ui.mdPageSize).toBeNull();
  });

  test("round-trips every MDjson format with the rest of the view matrix", () => {
    for (const detailMode of ["preview", "raw", "json"] as const) {
      const state = createGraphUiState();
      state.setup.path = "p//src/a.ts#Fn";
      state.current.view.depthCallers = 2;
      state.current.view.depthCallees = 4;
      state.current.view.depthSync = false;
      state.current.view.layout = "force";
      state.current.view.overlay = "balance";
      state.current.ui.detailMode = detailMode;

      const parsed = parseUiState(snapshotUiState(state));
      expect(parsed?.ui.detailMode).toBe(detailMode);

      const restored = createGraphUiState();
      restoreUiState(restored, parsed!);
      expect(restored.current.ui.detailMode).toBe(detailMode);
      expect(restored.current.view.depthCallers).toBe(2);
      expect(restored.current.view.depthCallees).toBe(4);
      expect(restored.current.view.layout).toBe("force");
      expect(restored.current.view.overlay).toBe("balance");
    }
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
