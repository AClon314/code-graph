import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

test("switch buttons are rounded squares except the wide renderer", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  for (const name of ["Node granularity", "Tree by", "View mode"]) {
    const box = await page.getByLabel(name).boundingBox();
    expect(box).toBeTruthy();
    expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1);
  }

  const renderer = await page.getByLabel("Graph renderer").boundingBox();
  expect(renderer).toBeTruthy();
  expect(renderer!.width).toBeGreaterThan(renderer!.height);
  finishPageIssues(issues, testInfo);
});

test("the depth capsule keeps one width across both shapes", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  const capsule = page.locator(".depth-capsule");
  const syncWidth = (await capsule.boundingBox())?.width;
  expect(syncWidth).toBeTruthy();
  await expect(page.getByLabel("Both depth")).toBeVisible();
  await expect(page.getByLabel("Sync depth")).toHaveText("🔗");

  await page.getByLabel("Sync depth").click();
  await expect(page.getByLabel("Caller depth")).toBeVisible();
  await expect(page.getByLabel("Callee depth")).toBeVisible();
  await expect(page.getByLabel("Sync depth")).toHaveText("{");
  const unsyncWidth = (await capsule.boundingBox())?.width;
  expect(unsyncWidth).toBeTruthy();
  expect(Math.abs(unsyncWidth! - syncWidth!)).toBeLessThanOrEqual(1);

  await page.getByLabel("Sync depth").click();
  await expect(page.getByLabel("Both depth")).toBeVisible();
  const restoredWidth = (await capsule.boundingBox())?.width;
  expect(restoredWidth).toBeTruthy();
  expect(Math.abs(restoredWidth! - syncWidth!)).toBeLessThanOrEqual(1);
  finishPageIssues(issues, testInfo);
});

test("footer rows share one compact control size and radius", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  const selectors = [
    ".brand-pill",
    ".path-bar .field",
    ".bar-actions .tool-button",
    ".split-action",
    ".view-toggle",
    ".depth-capsule",
    ".overlay-select",
    ".layout-select",
    ".symbol-filter summary",
  ];
  const metrics = await page.evaluate((items) => items.map((selector) => {
    const element = document.querySelector(selector);
    if (!element) return { selector, height: null, radius: "" };
    const box = element.getBoundingClientRect();
    return {
      selector,
      height: Math.round(box.height * 10) / 10,
      radius: getComputedStyle(element).borderRadius,
    };
  }), selectors);

  expect(metrics.filter((metric) => metric.height === null)).toEqual([]);
  const heights = metrics.map((metric) => metric.height as number);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  expect(new Set(metrics.map((metric) => metric.radius)).size).toBe(1);
  finishPageIssues(issues, testInfo);
});

test("path bar text keeps its vertical centre when the field activates", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  const field = page.locator(".path-bar .field");
  const before = await field.boundingBox();
  expect(before).toBeTruthy();

  await page.getByLabel("Path bar").click();
  const line = page.locator(".path-bar .cm-line").first();
  await expect(line).toBeVisible();
  const after = await field.boundingBox();
  const text = await line.boundingBox();
  expect(after).toBeTruthy();
  expect(text).toBeTruthy();
  expect(Math.abs(
    (after!.y + after!.height / 2) - (text!.y + text!.height / 2),
  )).toBeLessThanOrEqual(1.5);
  finishPageIssues(issues, testInfo);
});
