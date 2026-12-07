import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("node activation distinguishes direct edges from transitive path", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();

  await page.getByRole("button", { name: /UserRepo/ }).first().click();

  await expect(page.locator('.code-graph-node[data-relation="active"]')).toHaveCount(1);
  await expect(page.locator('.code-graph-node[data-relation="direct"]')).toHaveCount(2);
  await expect(page.locator('.code-graph-node[data-relation="path"]')).toHaveCount(1);
  await expect(page.locator('.code-graph-edge[data-relation="direct"]')).toHaveCount(2);
  await expect(page.locator('.code-graph-edge[data-relation="path"]')).not.toHaveCount(0);

  const direct = page.locator('.code-graph-edge[data-relation="direct"]').first();
  await expect(direct).toHaveAttribute("marker-start", /dot/);
  await expect(page.locator(".code-graph-node[data-relation=\"direct\"]").first()).toHaveClass(/is-direct/);
  await expect(page.locator(".code-graph-node[data-relation=\"path\"]").first()).toHaveClass(/is-path/);

  finishPageIssues(issues, testInfo);
});
