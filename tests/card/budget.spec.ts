import { expect, test } from "@playwright/test";

const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

function repository(count: number): string {
  return JSON.stringify({
    nodes: Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      label: index % 7 === 0 ? "Class" : "Function",
      name: `symbol${index}`,
      qualified_name: `fixture.pkg.mod${Math.floor(index / 12)}.symbol${index}`,
      file_path: `src/mod${Math.floor(index / 12)}/file${index % 12}.ts`,
      start_line: 1,
    })),
    edges: Array.from({ length: Math.max(count - 1, 0) }, (_, index) => ({
      id: index + 1,
      source: index + 1,
      target: index + 2,
      type: "CALLS",
    })),
    nodes_truncated: false,
    edges_truncated: false,
  });
}

async function openFixture(page: import("@playwright/test").Page, count: number): Promise<void> {
  // The card suite uses the cbm source only to exercise repository sizing; the
  // host config and renderer are deliberately absent, so the fixture is
  // independent of a running cbm daemon or a checked-in workspace config.
  await page.route("**/api/file**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/repository-map**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: repository(count),
    }),
  );
  await page.goto("/?path=fixture//");
  await expect(graph(page)).toBeVisible();
}

test("216 cards stay in the HTML card layer", async ({ page }) => {
  await openFixture(page, 216);
  // The fixture is a long chain; layered layout is taller than the minimum
  // zoom budget. Grid keeps all 216 cards inside the tested viewport.
  await page.getByLabel("Layout algorithm").selectOption("grid");
  await expect(page.locator(".code-graph-card")).toHaveCount(216);
  await expect(page.locator(".code-graph-lod-node")).toHaveCount(0);
  await expect(page.locator(".code-graph-card").first()).toBeVisible();
});

test("1587 nodes switch to the LOD path and remain selectable", async ({ page }) => {
  await openFixture(page, 1587);
  await expect(page.locator(".code-graph-card")).toHaveCount(0);
  await expect(page.locator(".code-graph-lod-node")).not.toHaveCount(0);
  await expect(page.locator(".code-graph-lod-node.is-active")).toHaveCount(0);

  await page.mouse.click(640, 360);
  await expect(page.locator(".code-graph-lod-node.is-active")).toHaveCount(1);
});
