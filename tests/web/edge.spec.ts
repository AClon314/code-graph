import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

test("clicking an edge highlights only that edge", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto("/?path=demo//src/features.ts%23useAlias");
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
    await expect(page.locator(".code-graph-edge[data-edge-id]").first()).toBeAttached();
  });

  const batch = page.locator(".code-graph-edge[data-edge-id]").first();
  const point = await batch.evaluate((element) => {
    const path = element as SVGPathElement;
    const mid = path.getPointAtLength(path.getTotalLength() / 2);
    const screen = mid.matrixTransform(path.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });

  await timed(testInfo, "click edge", 2_000, async () => {
    await page.mouse.click(point.x, point.y);
    await expect(page.locator(".code-graph-edge.is-selected")).toHaveCount(1);

    // A second click on the active edge keeps the highlight and runs the
    // camera reveal path; both endpoints are visible here, so the camera is
    // intentionally unchanged.
    await page.mouse.click(point.x, point.y);
    await expect(page.locator(".code-graph-edge.is-selected")).toHaveCount(1);
  });

  await timed(testInfo, "node click clears edge highlight", 2_000, async () => {
    await page.locator(".code-graph-node").first().click();
    await expect(page.locator(".code-graph-edge.is-selected")).toHaveCount(0);
  });

  finishPageIssues(issues, testInfo);
});
