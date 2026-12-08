import { describe, expect, test } from "bun:test";

import {
  CSS_CONFIG_FILE,
  CSS_CONFIG_TEMPLATE,
  PERSONAL_CONFIG_FILE,
  PERSONAL_CSS_CONFIG_FILE,
  PERSONAL_RENDERER_FILE,
  TEAM_CONFIG_FILE,
  backendConfig,
  configPaths,
  globalConfigRoot,
  loadOrCreateProjectConfig,
  loadProjectConfig,
  parseJsonc,
  projectConfigPaths,
  resolveNodeRendererPath,
  resolveProjectConfig,
  symbolFilterConfig,
} from "../src/lib/config";

const root = "/tmp/code-graph-workspace";
const globalRoot = "/tmp/code-graph-global";

function files(values: Record<string, string>) {
  return (path: string) => values[path] ?? null;
}

describe("config JSONC", () => {
  test("accepts comments and trailing commas", () => {
    expect(
      parseJsonc(`{
        // team defaults
        "backends": { "cbm": { "project": "gpen-js", }, },
        /* personal fallback */
      }`),
    ).toEqual({ backends: { cbm: { project: "gpen-js" } } });
  });

  test("uses the canonical workspace and global paths", () => {
    expect(projectConfigPaths(`${root}/`)).toEqual({
      visible: `${root}/${TEAM_CONFIG_FILE}`,
      hidden: `${root}/${PERSONAL_CONFIG_FILE}`,
    });
    expect(configPaths(root, globalRoot)).toEqual({
      global: {
        jsonc: `${globalRoot}/${TEAM_CONFIG_FILE}`,
        css: `${globalRoot}/${CSS_CONFIG_FILE}`,
        renderer: `${globalRoot}/code-graph.config.mjs`,
      },
      visible: {
        jsonc: `${root}/${TEAM_CONFIG_FILE}`,
        css: `${root}/${CSS_CONFIG_FILE}`,
        renderer: `${root}/code-graph.config.mjs`,
      },
      hidden: {
        jsonc: `${root}/${PERSONAL_CONFIG_FILE}`,
        css: `${root}/${PERSONAL_CSS_CONFIG_FILE}`,
        renderer: `${root}/${PERSONAL_RENDERER_FILE}`,
      },
    });
  });

  test("resolves the global config directory from XDG and platform homes", () => {
    expect(globalConfigRoot({ XDG_CONFIG_HOME: "/xdg", HOME: "/home/me" }, "linux")).toBe(
      "/xdg/code-graph",
    );
    expect(globalConfigRoot({ HOME: "/home/me" }, "linux")).toBe(
      "/home/me/.config/code-graph",
    );
    expect(globalConfigRoot({ HOME: "/home/me" }, "darwin")).toBe(
      "/home/me/Library/Application Support/code-graph",
    );
    expect(
      globalConfigRoot({ APPDATA: "C:/Users/me/AppData/Roaming" }, "win32"),
    ).toBe("C:/Users/me/AppData/Roaming/code-graph");
  });
});

describe("config layering", () => {
  test("global < visible workspace", async () => {
    const loaded = await loadProjectConfig(
      root,
      files({
        [`${globalRoot}/${TEAM_CONFIG_FILE}`]: `{ "backends": { "cbm": { "project": "global", "symbolEntry": "global.main" } } }`,
        [`${root}/${TEAM_CONFIG_FILE}`]: `{ "backends": { "cbm": { "project": "team" } } }`,
      }),
      globalRoot,
    );
    expect(backendConfig(loaded.config, "cbm")).toMatchObject({
      project: "team",
      symbolEntry: "global.main",
    });
    expect(loaded.sources).toEqual([
      { path: `${globalRoot}/${TEAM_CONFIG_FILE}`, layer: "global", found: true },
      { path: `${root}/${TEAM_CONFIG_FILE}`, layer: "workspace", found: true },
    ]);
    expect(loaded.ignored).toEqual([]);
  });

  test("hidden workspace replaces visible workspace instead of merging", async () => {
    const loaded = await loadProjectConfig(
      root,
      files({
        [`${globalRoot}/${TEAM_CONFIG_FILE}`]: `{ "backends": { "cbm": { "project": "global" } } }`,
        [`${root}/${TEAM_CONFIG_FILE}`]: `{ "backends": { "cbm": { "project": "team", "symbolEntry": "team.main" } } }`,
        [`${root}/${PERSONAL_CONFIG_FILE}`]: `{ "backends": { "cbm": { "symbolEntry": "personal.main" } } }`,
      }),
      globalRoot,
    );
    expect(backendConfig(loaded.config, "cbm")).toMatchObject({
      project: "global",
      symbolEntry: "personal.main",
    });
    expect(loaded.sources).toEqual([
      { path: `${globalRoot}/${TEAM_CONFIG_FILE}`, layer: "global", found: true },
      { path: `${root}/${PERSONAL_CONFIG_FILE}`, layer: "workspace", found: true },
    ]);
    expect(loaded.ignored).toEqual([`${root}/${TEAM_CONFIG_FILE}`]);
    expect(loaded.warnings).toEqual([
      `ignoring ${root}/${TEAM_CONFIG_FILE} because ${root}/${PERSONAL_CONFIG_FILE} exists`,
    ]);
  });

  test("deep merge replaces arrays and null deletes keys", async () => {
    const loaded = await loadProjectConfig(
      root,
      files({
        [`${globalRoot}/${TEAM_CONFIG_FILE}`]: `{
          "backends": { "cbm": { "project": "team", "symbolEntry": "team.main" } },
          "list": [1, 2]
        }`,
        [`${root}/${TEAM_CONFIG_FILE}`]: `{
          "backends": { "cbm": { "symbolEntry": null } },
          "list": [3]
        }`,
      }),
      globalRoot,
    );
    expect(loaded.config.backends?.cbm).toEqual({
      project: "team",
      symbolEntry: undefined,
    });
    expect((loaded.config as Record<string, unknown>).list).toEqual([3]);
  });

  test("keeps backend sections independent", async () => {
    const loaded = await loadProjectConfig(
      root,
      files({
        [`${root}/${TEAM_CONFIG_FILE}`]: `{
          "backends": { "scip": { "project": "scip-project", "symbolEntry": "scip.main" } }
        }`,
      }),
    );
    expect(backendConfig(loaded.config, "cbm")).toMatchObject({
      project: "",
      symbolEntry: "",
    });
    expect(backendConfig(loaded.config, "scip")).toMatchObject({
      project: "scip-project",
      symbolEntry: "scip.main",
    });
  });

  test("reports missing layers", async () => {
    const loaded = await loadProjectConfig(root, () => null, globalRoot);
    expect(loaded.config).toEqual({});
    expect(loaded.sources).toEqual([
      { path: `${globalRoot}/${TEAM_CONFIG_FILE}`, layer: "global", found: false },
      { path: `${root}/${TEAM_CONFIG_FILE}`, layer: "workspace", found: false },
    ]);
    expect(loaded.warnings).toEqual([]);
  });
});

test("normalizes the optional symbol filter", () => {
  expect(symbolFilterConfig({})).toEqual({ hide: [], includeUnknown: true });
  expect(
    symbolFilterConfig({ symbols: { hide: ["Variable", "Function"], includeUnknown: false } }),
  ).toEqual({ hide: ["variable", "function"], includeUnknown: false });
});

describe("renderer, CSS and effective paths", () => {
  test("uses hidden, visible, then global renderer", async () => {
    await expect(
      resolveNodeRendererPath(
        root,
        files({
          [`${globalRoot}/code-graph.config.mjs`]: "global",
          [`${root}/code-graph.config.mjs`]: "project",
          [`${root}/${PERSONAL_RENDERER_FILE}`]: "personal",
        }),
        globalRoot,
      ),
    ).resolves.toBe(`${root}/${PERSONAL_RENDERER_FILE}`);

    await expect(
      resolveNodeRendererPath(
        root,
        files({ [`${globalRoot}/code-graph.config.mjs`]: "global" }),
        globalRoot,
      ),
    ).resolves.toBe(`${globalRoot}/code-graph.config.mjs`);
  });

  test("resolves CSS and renderer with one workspace decision", async () => {
    const loaded = await resolveProjectConfig(
      root,
      files({
        [`${globalRoot}/${CSS_CONFIG_FILE}`]: "global",
        [`${root}/${CSS_CONFIG_FILE}`]: "visible",
        [`${root}/${PERSONAL_CSS_CONFIG_FILE}`]: "hidden",
        [`${globalRoot}/code-graph.config.mjs`]: "global",
        [`${root}/code-graph.config.mjs`]: "visible",
        [`${root}/${PERSONAL_RENDERER_FILE}`]: "hidden",
      }),
      globalRoot,
    );
    expect(loaded.paths.workspaceCss).toBe(`${root}/${PERSONAL_CSS_CONFIG_FILE}`);
    expect(loaded.paths.css).toEqual([
      `${globalRoot}/${CSS_CONFIG_FILE}`,
      `${root}/${PERSONAL_CSS_CONFIG_FILE}`,
    ]);
    expect(loaded.paths.renderer).toBe(`${root}/${PERSONAL_RENDERER_FILE}`);
    expect(loaded.ignored).toEqual([
      `${root}/${CSS_CONFIG_FILE}`,
      `${root}/code-graph.config.mjs`,
    ]);
  });
});

describe("project config creation", () => {
  test("creates visible workspace config when nothing exists", async () => {
    const written: Record<string, string> = {};
    const io = {
      readFile: (path: string) => written[path] ?? null,
      writeFile: (path: string, content: string) => {
        written[path] = content;
      },
    };

    const loaded = await loadOrCreateProjectConfig(root, io, globalRoot);
    expect(Object.keys(written)).toEqual([
      `${root}/${TEAM_CONFIG_FILE}`,
      `${root}/${CSS_CONFIG_FILE}`,
      `${root}/code-graph.config.mjs`,
    ]);
    expect(written[`${root}/${CSS_CONFIG_FILE}`]).toBe(CSS_CONFIG_TEMPLATE);
    expect(written[`${root}/code-graph.config.mjs`]).toContain("renderNodeText");
    expect(loaded.sources).toEqual([
      { path: `${globalRoot}/${TEAM_CONFIG_FILE}`, layer: "global", found: false },
      { path: `${root}/${TEAM_CONFIG_FILE}`, layer: "workspace", found: true },
    ]);
    expect(loaded.paths.jsonc).toBe(`${root}/${TEAM_CONFIG_FILE}`);
  });

  test("still creates a workspace config when only global exists", async () => {
    const written: Record<string, string> = {
      [`${globalRoot}/${TEAM_CONFIG_FILE}`]: `{ "project": "global" }`,
    };
    const loaded = await loadOrCreateProjectConfig(
      root,
      {
        readFile: (path) => written[path] ?? null,
        writeFile: (path: string, content: string) => {
          written[path] = content;
        },
      },
      globalRoot,
    );
    expect(Object.keys(written)).toContain(`${root}/${TEAM_CONFIG_FILE}`);
    expect(loaded.sources.at(-1)).toEqual({
      path: `${root}/${TEAM_CONFIG_FILE}`,
      layer: "workspace",
      found: true,
    });
  });

  test("does not create visible config when hidden exists", async () => {
    const written: string[] = [];
    const loaded = await loadOrCreateProjectConfig(
      root,
      {
        readFile: (path) =>
          path === `${root}/${PERSONAL_CONFIG_FILE}`
            ? `{ "backends": { "cbm": { "project": "personal" } } }`
            : null,
        writeFile: (path: string) => {
          written.push(path);
        },
      },
      globalRoot,
    );

    expect(written).toEqual([`${root}/code-graph.config.mjs`]);
    expect(backendConfig(loaded.config, "cbm").project).toBe("personal");
    expect(loaded.paths.jsonc).toBe(`${root}/${PERSONAL_CONFIG_FILE}`);
  });

  test("uses defaults when the project config cannot be created", async () => {
    const loaded = await loadOrCreateProjectConfig(
      root,
      {
        readFile: () => null,
        writeFile: () => {
          throw new Error("read-only workspace");
        },
      },
      globalRoot,
    );
    expect(loaded.config).toEqual({});
    expect(loaded.paths.jsonc).toBe(`${root}/${TEAM_CONFIG_FILE}`);
  });
});
