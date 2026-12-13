import { describe, expect, test } from "bun:test";

import { createGraphUiState } from "../src/lib/state/code-graph";
import {
  applyConfiguredView,
  configPatchForState,
} from "../src/lib/state/config-persist";

describe("config persistence", () => {
  test("writes graph/UI preferences but not session state", () => {
    const state = createGraphUiState();
    state.current.view.depthCallers = 2;
    state.current.view.depthCallees = 2;
    state.current.view.depthSync = true;
    state.current.view.granularity = "file";
    state.current.view.treeBy = "directory";
    state.current.view.hiddenLabels = ["variable"];
    state.current.ui.copyMode = "markdown";
    state.current.ui.setupOpen = true;

    const patch = configPatchForState(state) as Record<string, any>;
    expect(patch.graph.depth).toBe(2);
    expect(patch.graph.granularity).toBe("file");
    expect(patch.graph.treeBy).toBe("directory");
    expect(patch.labels.hide).toEqual(["variable"]);
    expect(patch.ui.copyMode).toBe("markdown");
    expect(patch.ui.setupOpen).toBeUndefined();
  });

  test("omits null depth and applies only present config keys", () => {
    const state = createGraphUiState();
    state.current.view.depthCallers = null;
    state.current.view.depthCallees = null;
    state.current.view.depthSync = true;
    const patch = configPatchForState(state) as Record<string, any>;
    expect("depth" in patch.graph).toBe(true);
    expect(patch.graph.depth).toBeUndefined();

    const applied = createGraphUiState();
    applyConfiguredView(applied, {
      graph: { depth: 3, layout: "force" },
      ui: { detailMode: "json" },
    });
    expect(applied.current.view.depthCallers).toBe(3);
    expect(applied.current.view.depthCallees).toBe(3);
    expect(applied.current.view.depthSync).toBe(true);
    expect(applied.current.view.layout).toBe("force");
    expect(applied.current.view.treeBy).toBe("none");
    expect(applied.current.ui.detailMode).toBe("json");

    applyConfiguredView(applied, { graph: { layout: "grid", treeBy: "directory" } });
    expect(applied.current.view.layout).toBe("layered");
    expect(applied.current.view.treeBy).toBe("directory");
  });
});
