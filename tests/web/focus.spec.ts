import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("view mode supports full, focus and lock", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto(startUrl);
    await expect(graph(page)).toBeVisible();
    await expect(page.getByLabel("View mode")).toHaveValue("full");
  });

  await timed(testInfo, "focus follows selection", 3_000, async () => {
    await page.getByLabel("View mode").selectOption("focus");
    await expect(page.getByLabel("View mode")).toHaveValue("focus");
    await expect(page.locator(".statusbar")).toContainText("focus");

    await page.getByRole("button", { name: /UserRepo/ }).first().click();
    await expect(page.getByLabel("View mode")).toHaveValue("focus");
  });

  await timed(testInfo, "lock ignores selection changes", 3_000, async () => {
    await page.getByLabel("View mode").selectOption("lock");
    await expect(page.getByLabel("View mode")).toHaveValue("lock");
    await expect(page.locator(".statusbar")).toContainText("locked");

    await page.getByRole("button", { name: /main/ }).first().click();
    await expect(page.getByLabel("View mode")).toHaveValue("lock");
  });

  await timed(testInfo, "lock to focus waits for the next node activation", 3_000, async () => {
    await page.getByLabel("View mode").selectOption("focus");
    await expect(page.getByLabel("View mode")).toHaveValue("focus");

    await page.getByRole("button", { name: /main/ }).first().click();
    await expect(page.getByLabel("View mode")).toHaveValue("focus");
  });

  finishPageIssues(issues, testInfo);
});

test("Ctrl+C leaves selected text to the browser", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await page.getByRole("button", { name: "forAI panel" }).click();
  const raw = page.locator(".ai-raw");
  await expect(raw).toContainText("UserRepo");
  await raw.getByText("UserRepo").first().dblclick();
  await page.keyboard.press("Control+C");

  // The app-level copy action would write a transient "Copied ..." notice.
  await expect(page.locator(".statusbar")).not.toContainText("Copied");
  finishPageIssues(issues, testInfo);
});
