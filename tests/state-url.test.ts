import { describe, expect, test } from "bun:test";

import { createGraphUiState } from "../src/lib/state/code-graph";
import { applyGraphUrlToState } from "../src/lib/state/url-sync";

describe("state URL bridge", () => {
  test("applies the portable path into project and entry", () => {
    const state = createGraphUiState();
    applyGraphUrlToState(
      state,
      "?path=demo//src/lib/user-repo.ts%23UserRepo",
    );
    expect(state.setup.project).toBe("demo");
    expect(state.setup.entry).toBe("demo.src.lib.user-repo.UserRepo");
    expect(state.setup.path).toBe("demo//src/lib/user-repo.ts#UserRepo");
  });

  test("keeps view preferences out of the URL", () => {
    const state = createGraphUiState();
    state.current.view.depthCallers = 4;
    state.current.view.depthCallees = 4;
    state.current.view.layout = "force";
    applyGraphUrlToState(state, "?path=demo//src/main.ts%23main");
    expect(state.current.view.depthCallers).toBe(4);
    expect(state.current.view.depthCallees).toBe(4);
    expect(state.current.view.layout).toBe("force");
  });

  test("ignores the old verbose query", () => {
    const state = createGraphUiState();
    applyGraphUrlToState(
      state,
      "?source=cbm&project=p&symbol=p.main&depth=3",
    );
    expect(state.setup.project).toBe("demo");
    expect(state.setup.entry).toBe("");
  });
});
