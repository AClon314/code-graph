import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";

test("project → path bar → search → jump", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load app", 4_000, async () => {
    await page.goto(startUrl);
    await expect(page.getByRole("button", { name: "Code Graph setup" })).toBeVisible();
    await expect(page.getByRole("group", { name: /Call graph for demo\.src\.features\.useAlias/ })).toBeVisible();
    await expect(page).toHaveURL(/\?path=demo\/\/src\/features\.ts%23useAlias$/);
    await expect(page).not.toHaveURL(/source=|project=|symbol=|depth=|layout=/);
  });

  await timed(testInfo, "open project setup", 1_500, async () => {
    await page.locator(".brand-pill").click();
    const setup = page.getByRole("complementary", { name: "Setup" });
    await expect(setup).toBeVisible();
    await expect(setup.locator(".field .setup-meta")).toHaveText("demo");
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(setup).toBeHidden();
  });

  await timed(testInfo, "change symbol entry", 4_000, async () => {
    await page.getByLabel("Path bar").click();
    const entry = page.getByRole("combobox", { name: "Path bar" });
    await entry.press("Control+A");
    await entry.pressSequentially("demo.src.main.main");
    await expect(
      page.getByRole("group", { name: /Call graph for demo\.src\.main\.main/ }),
    ).toBeVisible();
  });

  await timed(testInfo, "search and inspect", 3_000, async () => {
    await page.getByRole("button", { name: "Toggle search" }).click();
    const search = page.getByRole("search", { name: "Graph search" });
    await expect(search.getByText("0/0")).toBeVisible();
    await page.getByLabel("Search graph").fill("UserRepo");
    await expect(search.getByText("0/1")).toBeVisible();
    await page.getByLabel("Search graph").press("Enter");
    await expect(search.getByText("1/1")).toBeVisible();
    const details = page.getByRole("complementary", { name: "MDjson" });
    await expect(details).toBeHidden();
    await page.getByRole("button", { name: "MDjson panel" }).click();
    await expect(details).toBeVisible();
    await expect(details.locator(".ai-raw")).toContainText("UserRepo");
  });

  await timed(testInfo, "jump to source", 3_000, async () => {
    await page.getByRole("button", { name: /UserRepo/ }).first().dblclick();
    await expect(page.getByText("Opened src/lib/user-repo.ts:2:1")).toBeVisible();
  });

  finishPageIssues(issues, testInfo);
});

test("empty path bar shows the root-entry overview", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load entry overview", 4_000, async () => {
    await page.goto("/");
    await expect(page.getByLabel("Path bar")).not.toHaveValue("");
    await expect(page.getByRole("group", { name: /Call graph for all entries/ })).toBeVisible();
    await expect(page.locator(".code-graph-node")).toHaveCount(1);
    await expect(page.getByLabel("Node granularity")).toBeVisible();
    await expect(page.getByLabel("Tree by")).toBeVisible();
  });

  finishPageIssues(issues, testInfo);
});

test("view options survive reload and stay out of the URL", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto(startUrl);
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  });

  await timed(testInfo, "set depth", 2_000, async () => {
    const depth = page.getByLabel("Caller depth");
    await depth.fill("3");
    await depth.press("Enter");
    await expect(page.getByLabel("Callee depth")).toHaveValue("3");
    await expect(page).not.toHaveURL(/depth=/);
  });

  await timed(testInfo, "switch layout", 2_000, async () => {
    await page.getByLabel("Layout algorithm").selectOption("force");
    await expect(page).not.toHaveURL(/layout=/);
  });

  await timed(testInfo, "depth survives path-bar focus", 2_000, async () => {
    await page.getByLabel("Path bar").click();
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Caller depth")).toHaveValue("3");
    await expect(page.getByLabel("Callee depth")).toHaveValue("3");
  });

  await timed(testInfo, "remember panels and copy mode", 2_000, async () => {
    await page.locator(".brand-pill").click();
    await page.getByRole("button", { name: "MDjson panel", exact: true }).click();
    await page.getByLabel("Copy mode").selectOption("markdown");
  });

  await timed(testInfo, "reload and restore view", 3_000, async () => {
    await page.reload();
    await expect(page.getByLabel("Caller depth")).toHaveValue("3");
    await expect(page.getByLabel("Callee depth")).toHaveValue("3");
    await expect(page.getByLabel("Layout algorithm")).toHaveValue("force");
    await expect(page.getByRole("complementary", { name: "Setup" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "MDjson" })).toBeVisible();
    await expect(page.getByLabel("Copy mode")).toHaveValue("markdown");
  });

  await timed(testInfo, "empty depth = full graph", 4_000, async () => {
    await page.getByLabel("Caller depth").fill("");
    await page.getByLabel("Caller depth").press("Enter");
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Caller depth")).toHaveValue("");
    await expect(page.getByLabel("Callee depth")).toHaveValue("");
  });

  finishPageIssues(issues, testInfo);
});

test("input route opens the node renderer editor", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load input route", 4_000, async () => {
    const file = fileURLToPath(new URL("../../code-graph.config.mjs", import.meta.url));
    await page.goto(`/input?path=${file}&theme=dark`);
    await expect(page.getByRole("heading", { name: "code-graph.config.mjs" })).toBeVisible();
    await expect(page.locator(".cm-content")).toContainText("renderNodeText");
    await expect(page.locator("link[data-code-graph-config]")).toHaveCount(2);
  });

  finishPageIssues(issues, testInfo);
});
