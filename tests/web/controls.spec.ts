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
