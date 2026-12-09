import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

function translate(value: string | null): { x: number; y: number } {
  const match = /translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(value ?? "");
  return { x: Number(match?.[1] ?? 0), y: Number(match?.[2] ?? 0) };
}

function scaleOf(value: string | null): number {
  return Number(/scale\(([-\d.]+)\)/.exec(value ?? "")?.[1] ?? 0);
}

test("holding two orthogonal arrows pans diagonally", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(graph(page)).toBeVisible();
  await expect(page.locator("g.graph-viewport")).toBeVisible();
  const before = translate(await page.locator("g.graph-viewport").getAttribute("transform"));

  await page.keyboard.down("ArrowLeft");
  await page.keyboard.down("ArrowDown");
  await page.waitForTimeout(80);
  const moved = translate(await page.locator("g.graph-viewport").getAttribute("transform"));
  await page.waitForTimeout(180);
  const held = translate(await page.locator("g.graph-viewport").getAttribute("transform"));
  await page.keyboard.up("ArrowDown");
  await page.keyboard.up("ArrowLeft");

  expect(moved.x).toBeGreaterThan(before.x);
  expect(moved.y).toBeLessThan(before.y);
  // A held key keeps moving without waiting for the OS key-repeat event.
  expect(held.x).toBeGreaterThan(moved.x);
  expect(held.y).toBeLessThan(moved.y);
  finishPageIssues(issues, testInfo);
});

test("holding a zoom key zooms continuously", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(graph(page)).toBeVisible();
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");

  const transform = page.locator("g.graph-viewport");
  const before = scaleOf(await transform.getAttribute("transform"));
  await page.keyboard.down("-");
  await page.waitForTimeout(100);
  const moved = scaleOf(await transform.getAttribute("transform"));
  await page.waitForTimeout(180);
  const held = scaleOf(await transform.getAttribute("transform"));
  await page.keyboard.up("-");

  expect(moved).toBeLessThan(before);
  // A held key keeps zooming without waiting for the OS key-repeat event.
  expect(held).toBeLessThan(moved);
  finishPageIssues(issues, testInfo);
});
