import { describe, expect, test } from "bun:test";

import { updateConfigText } from "../src/lib/config-write";

describe("config write", () => {
  test("preserves comments and unrelated keys", () => {
    const before = `{
  // keep this
  "version": 1,
  "graph": {
    "depth": 2
  }
}
`;
    const after = updateConfigText(before, {
      graph: { depth: 3, layout: "force" },
      ui: { copyMode: "markdown" },
    });
    expect(after).toContain("// keep this");
    expect(after).toContain('"depth": 3');
    expect(after).toContain('"layout": "force"');
    expect(after).toContain('"copyMode": "markdown"');
  });

  test("removes an undefined leaf and writes explicit null", () => {
    const before = `{ "graph": { "depth": 2, "treeBy": "directory" } }\n`;
    const after = updateConfigText(before, {
      graph: { depth: undefined, treeBy: null },
    });
    expect(after).not.toContain('"depth"');
    expect(after).toContain('"treeBy": null');
  });
});
