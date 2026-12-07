import { describe, expect, test } from "bun:test";

import { cbmUrlFix, fixFor, restartCbmFix } from "../src/lib/settings-fix";

describe("settings fixes", () => {
  test("routes missing projects to the active backend setting", () => {
    expect(fixFor(new Error("unknown project: demo"), "cbm").action).toBe("config");
    expect(fixFor(new Error("project not found"), "scip").action).toBe("config");
  });

  test("routes symbol errors and falls back to the cbm URL", () => {
    expect(fixFor(new Error("symbol entry missing"), "cbm").action).toBe("config");
    expect(fixFor(new Error("connection refused"), "cbm")).toEqual({
      ...restartCbmFix(),
    });
    expect(fixFor(new Error("something else"), "cbm")).toEqual({
      ...cbmUrlFix(),
      action: "settings",
    });
    expect(fixFor(new Error("cbm /api/symbol 500: "), "cbm")).toEqual(restartCbmFix());
  });
});
