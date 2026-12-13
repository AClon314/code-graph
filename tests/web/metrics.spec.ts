import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

test("secondary-analysis overlays decorate the current graph", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");

  const overlay = page.getByLabel("Metric overlay");
  await expect(overlay).toHaveValue("");
  await expect(overlay.locator("option").first()).toHaveText("");
  await overlay.selectOption("traffic");
  await expect(page.locator(".code-graph-metric-layer.metric-traffic")).toBeVisible();
  await expect(page.locator(".code-graph-card.has-metric").first()).toContainText(/in \d+ · out \d+/);
  await expect(page.locator(".graph-metric-legend")).toContainText("callers + callees");

  await overlay.selectOption("fragility");
  await expect(page.locator(".code-graph-metric-layer.metric-fragility")).toBeVisible();
  await expect(page.locator(".code-graph-card-metric").first()).toContainText(/I \d\.\d\d/);

  await overlay.selectOption("risk");
  await expect(page.locator(".code-graph-metric-layer.metric-risk")).toBeVisible();
  await expect(page.locator(".graph-metric-legend")).toContainText("cycle");

  await overlay.selectOption("balance");
  await expect(page.locator(".code-graph-metric-layer.metric-balance")).toBeVisible();
  await expect(page.locator(".graph-metric-legend")).toContainText("long dash = deep");
  await expect(page.locator(".code-graph-card-metric").first()).toContainText(
    /deep|flat|bal|leaf/,
  );

  await overlay.selectOption("");
  await expect(overlay).toHaveValue("");
  await expect(page.locator(".code-graph-metric-layer")).toHaveCount(0);
  await expect(page.locator(".graph-metric-legend")).toHaveCount(0);
  finishPageIssues(issues, testInfo);
});
