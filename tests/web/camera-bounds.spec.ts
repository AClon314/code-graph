import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

test("holding an arrow stops the camera centre at the expanded node bbox", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await expect(page.locator(".code-graph-card")).toHaveCount(4);

  const before = await page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>(".code-graph-card")];
    const boxes = cards.map((card) => ({
      x: Number.parseFloat(card.style.left),
      y: Number.parseFloat(card.style.top),
      width: Number.parseFloat(card.style.width),
      height: Number.parseFloat(card.style.height),
    }));
    const minX = Math.min(...boxes.map((box) => box.x));
    const minY = Math.min(...boxes.map((box) => box.y));
    const maxX = Math.max(...boxes.map((box) => box.x + box.width));
    const maxY = Math.max(...boxes.map((box) => box.y + box.height));
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  });

  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(3000);
  await page.keyboard.up("ArrowLeft");

  const center = await page.evaluate(() => {
    const viewport = document.querySelector<SVGSVGElement>(".graph-svg")!;
    const group = document.querySelector<SVGGElement>("g.graph-viewport")!;
    const raw = group.getAttribute("transform") ?? "";
    const translate = /translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(raw);
    const scale = /scale\(([-\d.]+)\)/.exec(raw);
    const current = {
      x: Number(translate?.[1] ?? 0),
      y: Number(translate?.[2] ?? 0),
      k: Number(scale?.[1] ?? 1),
    };
    return {
      x: (viewport.clientWidth / 2 - current.x) / current.k,
      y: (viewport.clientHeight / 2 - current.y) / current.k,
    };
  });

  // The allowed centre is the node bbox expanded by 100% on both sides.
  expect(center.x).toBeLessThanOrEqual(before.maxX + before.width + 1);
  expect(center.x).toBeGreaterThanOrEqual(before.minX - before.width - 1);
  expect(center.y).toBeLessThanOrEqual(before.maxY + before.height + 1);
  expect(center.y).toBeGreaterThanOrEqual(before.minY - before.height - 1);
  finishPageIssues(issues, testInfo);
});
