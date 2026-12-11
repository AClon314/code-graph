import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

test("full layout starts from grid and asks ELK's worker for the final pass", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  let workerRequested = false;
  page.on("request", (request) => {
    if (/elk-worker/i.test(request.url())) workerRequested = true;
  });

  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await expect.poll(() => workerRequested).toBe(true);

  const layout = page.getByLabel("Layout algorithm");
  await expect(layout).toHaveValue("layered");
  await expect(layout.locator("option")).toHaveText(["↴ layered", "🕸 force", "田 grid"]);
  await layout.selectOption("grid");
  await expect(layout).toHaveValue("grid");

  finishPageIssues(issues, testInfo);
});
