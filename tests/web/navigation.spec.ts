import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

function translate(value: string | null): { x: number; y: number } {
  const match = /translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(value ?? "");
  return { x: Number(match?.[1] ?? 0), y: Number(match?.[2] ?? 0) };
}

test("holding two orthogonal arrows pans diagonally", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(graph(page)).toBeVisible();
  await expect(page.locator("g.graph-viewport")).toBeVisible();
  const before = translate(await page.locator("g.graph-viewport").getAttribute("transform"));

  await page.keyboard.down("ArrowLeft");
  await page.keyboard.down("ArrowDown");
  await page.waitForTimeout(100);
  const after = translate(await page.locator("g.graph-viewport").getAttribute("transform"));
  await page.keyboard.up("ArrowDown");
  await page.keyboard.up("ArrowLeft");

  expect(after.x).toBeGreaterThan(before.x);
  expect(after.y).toBeLessThan(before.y);
  finishPageIssues(issues, testInfo);
});
