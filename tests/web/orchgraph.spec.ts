import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("the orchgraph renderer loads its terminal layout in the browser", async ({
  page,
}, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await page.getByLabel("Graph renderer").click();
  await expect(page.getByLabel("Graph renderer")).toHaveText("orchgraph");

  await expect(page.locator(".terminal-art-text")).toBeVisible();
  await expect(page.locator(".graph-overlay.error")).toHaveCount(0);
  await expect(page.locator(".terminal-node-hit")).not.toHaveCount(0);

  finishPageIssues(issues, testInfo);
});
