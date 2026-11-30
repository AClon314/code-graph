import { describe, expect, test } from "bun:test";

import {
  cbmProjectNameCandidates,
  cbmProjectNameForIndex,
  cbmProjectNameFromPath,
  deleteCbmProjectViaApi,
  fetchCbmProjects,
  parseCbmProjects,
  staleCbmProjects,
  type CbmFetch,
} from "../src/lib/cbm-projects";

const sample = `projects_refs: 2  (cols: id prefix)
  0 /home/me/work
projects_ref_rule: @N+suffix=prefix+suffix
projects: 3  (cols: name root_path branch)
  project-a @0+app main
  project-b /srv/b -
  project-a @0+app main
total: 3
returned: 3
has_more: false`;

describe("cbm project discovery", () => {
  test("parses the list_projects table without refs", () => {
    expect(parseCbmProjects(sample)).toEqual(["project-a", "project-b"]);
  });

  test("returns no projects for unrelated text", () => {
    expect(parseCbmProjects("error: unavailable")).toEqual([]);
    expect(parseCbmProjects("")).toEqual([]);
  });

  test("fetches through the read-only /rpc endpoint", async () => {
    const calls: unknown[] = [];
    const fetchCbm: CbmFetch = async (request) => {
      calls.push(request);
      return {
        status: 200,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { content: [{ type: "text", text: sample }] },
        }),
      };
    };
    await expect(fetchCbmProjects(fetchCbm)).resolves.toEqual([
      "project-a",
      "project-b",
    ]);
    expect(calls[0]).toMatchObject({ path: "/rpc", method: "POST" });
  });

  test("uses the last folder segment by default", () => {
    expect(
      cbmProjectNameFromPath("/home/n/document/code/gpen/gpen-js/rules/cbm/graph-ui-svelte"),
    ).toBe("graph-ui-svelte");
    expect(cbmProjectNameFromPath("/tmp/我的 project")).toBe("e68891e79a84-project");
  });

  test("prepends parent folders only when the short name collides", () => {
    const path = "/home/n/document/code/gpen/gpen-js/rules/cbm/graph-ui-svelte";
    expect(cbmProjectNameCandidates(path).slice(0, 3)).toEqual([
      "graph-ui-svelte",
      "cbm--graph-ui-svelte",
      "rules--cbm--graph-ui-svelte",
    ]);
    expect(
      cbmProjectNameForIndex(path, [
        { name: "graph-ui-svelte", rootPath: "/other/graph-ui-svelte", branch: "main" },
      ]),
    ).toBe("cbm--graph-ui-svelte");
    expect(
      cbmProjectNameForIndex(path, [
        { name: "graph-ui-svelte", rootPath: "/other/graph-ui-svelte", branch: "main" },
        { name: "cbm--graph-ui-svelte", rootPath: "/other/cbm", branch: "main" },
      ]),
    ).toBe("rules--cbm--graph-ui-svelte");
  });

  test("reuses an existing index for the same root, including old names", () => {
    const path = "/home/n/document/code/gpen/gpen-js/rules/cbm/graph-ui-svelte";
    expect(
      cbmProjectNameForIndex(path, [
        {
          name: "home-n-document-code-gpen-gpen-js-rules-cbm-graph-ui-svelte",
          rootPath: path,
          branch: "main",
        },
      ]),
    ).toBe("home-n-document-code-gpen-gpen-js-rules-cbm-graph-ui-svelte");
  });

  test("selects projects whose last index is older than the cutoff", async () => {
    const fetchCbm: CbmFetch = async (request) => {
      if (request.path === "/rpc") {
        return {
          status: 200,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [{ type: "text", text: sample }] },
          }),
        };
      }
      const name = request.query?.name;
      return {
        status: 200,
        body: JSON.stringify({
          status: "healthy",
          indexed_at: name === "project-a" ? "2026-01-01T00:00:00Z" : "2026-11-01T00:00:00Z",
        }),
      };
    };
    await expect(
      staleCbmProjects(fetchCbm, 30, Date.parse("2026-11-23T00:00:00Z")),
    ).resolves.toEqual([{ name: "project-a", rootPath: "@0+app", branch: "main" }]);
    await expect(staleCbmProjects(fetchCbm, 0)).resolves.toEqual([
      { name: "project-a", rootPath: "@0+app", branch: "main" },
      { name: "project-b", rootPath: "/srv/b", branch: "-" },
    ]);
  });

  test("deletes through the UI mutation route instead of /rpc", async () => {
    const calls: Array<{ path: string; method?: string; query?: Record<string, string> }> = [];
    await deleteCbmProjectViaApi(async (request) => {
      calls.push({ path: request.path, method: request.method, query: request.query });
      return { status: 200, body: '{"deleted":true}' };
    }, "my project");
    expect(calls).toEqual([
      { path: "/api/project", method: "DELETE", query: { name: "my project" } },
    ]);
  });

  test("does not throw on malformed RPC responses", async () => {
    await expect(
      fetchCbmProjects(async () => ({ status: 200, body: "not json" })),
    ).resolves.toEqual([]);
    await expect(
      fetchCbmProjects(async () => ({ status: 500, body: "" })),
    ).resolves.toEqual([]);
  });
});
