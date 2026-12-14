import { expect, test } from "@playwright/test";

const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

// cbm repository-map ids are numeric; keep the tree shape explicit:
// 1 -> 2 -> 3 -> 4, 1 -> 5 -> 6 -> 7
const NODES = ["1", "2", "3", "4", "5", "6", "7"];
const EDGES: [string, string][] = [
  ["1", "2"],
  ["2", "3"],
  ["3", "4"],
  ["1", "5"],
  ["5", "6"],
  ["6", "7"],
];

function repository(): string {
  const index = new Map(NODES.map((id, i) => [id, i + 1]));
  return JSON.stringify({
    nodes: NODES.map((id) => ({
      id: index.get(id),
      label: "Function",
      name: `node${id}`,
      qualified_name: `q${id}`,
      file_path: "src/tree.ts",
      start_line: 1,
    })),
    edges: EDGES.map(([source, target], i) => ({
      id: i + 1,
      source: index.get(source),
      target: index.get(target),
      type: "CALLS",
    })),
    nodes_truncated: false,
    edges_truncated: false,
  });
}

async function openTree(page: import("@playwright/test").Page): Promise<void> {
  await page.route("**/api/file**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/repository-map**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: repository() }),
  );
  await page.goto("/?path=fixture//");
  await expect(graph(page)).toBeVisible();
  await expect(page.locator(".code-graph-card")).toHaveCount(NODES.length);
}

function selection(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(() => (window as unknown as {
    codeGraph: { current: { selection: { id: string } } };
  }).codeGraph.current.selection.id);
}

test("W/S remembers the branch after climbing to an ancestor", async ({ page }) => {
  await openTree(page);
  await page.locator('.code-graph-card[data-node-id="5"]').click();
  await expect.poll(() => selection(page)).toBe("5");

  await page.keyboard.press("s");
  await page.keyboard.press("s");
  await expect.poll(() => selection(page)).toBe("7");

  await page.keyboard.press("w");
  await page.keyboard.press("w");
  await expect.poll(() => selection(page)).toBe("5");

  await page.keyboard.press("s");
  await page.keyboard.press("s");
  await expect.poll(() => selection(page)).toBe("7");

  await page.keyboard.press("w");
  await page.keyboard.press("w");
  await expect.poll(() => selection(page)).toBe("5");

  await page.keyboard.press("a");
  await expect.poll(() => selection(page)).toBe("2");
  await page.keyboard.press("s");
  await page.keyboard.press("s");
  await expect.poll(() => selection(page)).toBe("4");
});

test("activating a node in a locked repository keeps the full graph", async ({ page }) => {
  await openTree(page);
  await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "true");
  await expect(graph(page)).toHaveAccessibleName(/repository: 7 nodes/);
  const pathBefore = await page.getByLabel("Path bar").inputValue();

  await page.locator('.code-graph-card[data-node-id="5"]').click();

  await expect(page.locator(".code-graph-card.is-selected")).toHaveCount(1);
  await expect(page.locator(".code-graph-card")).toHaveCount(NODES.length);
  await expect(graph(page)).toHaveAccessibleName(/repository: 7 nodes/);
  await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Path bar")).toHaveValue(pathBefore);
});
