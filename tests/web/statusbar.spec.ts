import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

test("the status bar scrolls instead of wrapping on a narrow viewport", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  const bar = page.locator(".statusbar");
  const metrics = await bar.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      wrap: style.flexWrap,
      overflowX: style.overflowX,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    };
  });
  expect(metrics.wrap).toBe("nowrap");
  expect(metrics.overflowX).toBe("auto");
  expect(metrics.scrollWidth).toBeGreaterThanOrEqual(metrics.clientWidth);

  await page.getByRole("button", { name: "Copy", exact: true }).click();
  const message = page.locator(".status-message");
  await expect(message).toBeVisible();
  const ratio = await message.evaluate((element) => {
    const left = element.closest(".status-left");
    return element.getBoundingClientRect().width / (left?.getBoundingClientRect().width || 1);
  });
  expect(ratio).toBeLessThanOrEqual(0.51);
  finishPageIssues(issues, testInfo);
});
