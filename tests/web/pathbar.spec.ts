import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

// The path bar is the primary mobile entry point; completion must work from
// the virtual keyboard and from the trailing chevron.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test("path bar completion opens from typing and the chevron", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  const list = page.locator(".cm-tooltip-autocomplete");
  await page.getByRole("button", { name: "Show completion options" }).click();
  await expect(list).toBeVisible();
  await expect(list).toContainText("useAlias");
  expect(
    await list.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rect.x + rect.width / 2,
        rect.y + rect.height / 2,
      );
      return Boolean(hit?.closest(".cm-tooltip-autocomplete"));
    }),
  ).toBe(true);

  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await page.getByLabel("Path bar").click();
  const entry = page.getByRole("combobox", { name: "Path bar" });
  await entry.press("Control+A");
  await entry.pressSequentially("dem");
  await expect(list).toBeVisible();
  await expect(list).toContainText("demo");

  await entry.press("Escape");
  await expect(page.getByRole("button", { name: "Show completion options" })).toBeVisible();
  await page.getByRole("button", { name: "Show completion options" }).click();
  await expect(list).toBeVisible();

  finishPageIssues(issues, testInfo);
});
