import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

test("clicking an edge highlights only that edge", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto("/?path=demo//src/features.ts%23useAlias");
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
    await expect(page.locator(".code-graph-edge-hit").first()).toBeAttached();
  });

  const hit = page.locator(".code-graph-edge-hit").first();
  const edgeId = await hit.getAttribute("data-edge-id");
  expect(edgeId).toBeTruthy();

  await timed(testInfo, "click edge", 2_000, async () => {
    // Click the midpoint of the first segment, not the bbox centre: a curved
    // polyline's bbox centre may not lie on its stroke.
    const point = await hit.evaluate((element) => {
      const polyline = element as SVGPolylineElement;
      const points = polyline.points;
      const start = points.getItem(0);
      const end = points.getItem(Math.min(1, points.numberOfItems - 1));
      const mid = new DOMPoint((start.x + end.x) / 2, (start.y + end.y) / 2);
      const screen = mid.matrixTransform(polyline.getScreenCTM()!);
      return { x: screen.x, y: screen.y };
    });
    await page.mouse.click(point.x, point.y);

    const edge = page.locator(`.code-graph-edge[data-edge-id="${edgeId}"]`);
    await expect(edge).toHaveClass(/is-selected/);

    // A second click on the active edge keeps the highlight and runs the
    // camera reveal path; both endpoints are visible here, so the camera is
    // intentionally unchanged.
    await page.mouse.click(point.x, point.y);
    await expect(edge).toHaveClass(/is-selected/);
  });

  await timed(testInfo, "node click clears edge highlight", 2_000, async () => {
    await page.locator(".code-graph-node").first().click();
    await expect(
      page.locator(`.code-graph-edge[data-edge-id="${edgeId}"]`),
    ).not.toHaveClass(/is-selected/);
  });

  finishPageIssues(issues, testInfo);
});
