import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("a text selection turns the copy mode into a non-interactive label", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(graph(page)).toBeVisible();
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");

  await page.evaluate(() => {
    const target = document.querySelector(".status-left");
    const range = document.createRange();
    range.selectNodeContents(target!);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });

  await expect(page.locator(".mode-selection")).toHaveText("selection");
  await expect(page.locator(".split-action").first().locator("select")).toHaveCount(0);

  await page.getByRole("button", { name: "Copy selection" }).click();
  await expect(page.locator(".statusbar")).toContainText("Copied");
  finishPageIssues(issues, testInfo);
});
