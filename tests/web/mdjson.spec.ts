import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";

test("idle MDjson ranks nodes and paginates locally", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto("/?path=demo//");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await page.getByRole("button", { name: "MDjson panel" }).click();

  const panel = page.getByRole("complementary", { name: "MDjson" });
  await expect(panel).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "MDjson page", exact: true })).toHaveValue("1");
  await expect(page.getByRole("spinbutton", { name: "MDjson page size", exact: true })).toHaveValue(
    "20",
  );

  await page.getByLabel("Metric overlay").selectOption("traffic");
  await expect(panel.locator(".ai-raw")).toContainText("Ranked by call traffic");
  await expect(panel.locator(".ai-raw")).toContainText("1. ");

  await page.getByRole("spinbutton", { name: "MDjson page size", exact: true }).fill("");
  await expect(
    page.getByRole("spinbutton", { name: "MDjson page size", exact: true }),
  ).toHaveAttribute("placeholder", "∞");
  await expect(page.getByRole("spinbutton", { name: "MDjson page", exact: true })).toBeDisabled();
  await expect(panel.locator(".ai-raw")).toContainText("all rows");

  finishPageIssues(issues, testInfo);
});

test("copy {MD} follows the MDjson format mode", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(startUrl);
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await page.getByRole("button", { name: "MDjson panel" }).click();
  await expect(page.getByLabel("Copy mode").locator('option[value="markdown"]')).toHaveText(
    "{MD}",
  );
  await expect(page.getByLabel("Copy mode").locator('option[value="json"]')).toHaveCount(0);
  await page.getByLabel("Copy mode").selectOption("markdown");

  const panel = page.getByRole("complementary", { name: "MDjson" });
  await panel.getByRole("button", { name: "JSON", exact: true }).click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.locator(".statusbar")).toContainText("Copied {MD} JSON");
  const json = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(json)).toHaveProperty("self");

  await panel.getByRole("button", { name: "Raw", exact: true }).click();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.locator(".statusbar")).toContainText("Copied {MD} Markdown");
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown).toContain("# demo/");
  expect(markdown).toContain("#### Callers");

  finishPageIssues(issues, testInfo);
});
