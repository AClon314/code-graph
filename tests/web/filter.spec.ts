import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

test("labels control hides and restores a canonical kind", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto("/?path=demo//src/features.ts%23useAlias");
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
    await expect(page.locator('.code-graph-node[data-kind="Function"]').first()).toBeVisible();
  });

  const filter = page.locator(".symbol-filter");
  await expect(filter.locator("summary")).toContainText("labels");
  await timed(testInfo, "hide functions", 2_000, async () => {
    await filter.locator("summary").click();
    await filter.getByRole("checkbox", { name: "function" }).uncheck();
    await expect(page.locator('.code-graph-node[data-kind="Function"]')).toHaveCount(0);
  });

  await timed(testInfo, "restore functions", 2_000, async () => {
    await filter.getByRole("checkbox", { name: "function" }).check();
    await expect(page.locator('.code-graph-node[data-kind="Function"]').first()).toBeVisible();
  });

  finishPageIssues(issues, testInfo);
});
