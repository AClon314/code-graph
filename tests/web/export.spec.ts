import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

test("Save downloads the pure SVG snapshot", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");

  const downloadStarted = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const download = await downloadStarted;
  const path = await download.path();
  expect(path).toBeTruthy();
  const svg = await readFile(path!, "utf8");
  expect(svg).toContain("<svg");
  expect(svg).toContain("code-graph-node-card");
  expect(svg).toContain("<style>");
  expect(svg).not.toContain("code-graph-edge-hit");

  finishPageIssues(issues, testInfo);
});
