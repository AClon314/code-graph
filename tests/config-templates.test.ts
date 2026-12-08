import { describe, expect, test } from "bun:test";

import {
  CSS_CONFIG_TEMPLATE,
  TEAM_CONFIG_TEMPLATE,
} from "../src/lib/config";
import { JSON_CONFIG_TEMPLATE, configTemplateForPath } from "../src/lib/config-templates";

describe("config file templates", () => {
  test("uses JSONC, JSON, CSS and renderer templates by extension", () => {
    expect(configTemplateForPath("/repo/code-graph.config.jsonc")).toBe(TEAM_CONFIG_TEMPLATE);
    expect(configTemplateForPath("/repo/.code-graph.config.json")).toBe(JSON_CONFIG_TEMPLATE);
    expect(configTemplateForPath("CODE-GRAPH.CONFIG.CSS")).toBe(CSS_CONFIG_TEMPLATE);
    expect(configTemplateForPath("/repo/code-graph.config.mjs")).toContain("renderNodeText");
    expect(configTemplateForPath("/repo/code-graph.config.mjs")).not.toContain("renderNodeHtml");
    expect(configTemplateForPath("/repo/.code-graph.config.js")).toContain("renderNodeText");
  });

  test("leaves unknown extensions empty", () => {
    expect(configTemplateForPath("/repo/README.md")).toBe("");
  });
});
