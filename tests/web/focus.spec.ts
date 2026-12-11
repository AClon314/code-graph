import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("unlock follows the active node and lock anchors it", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto(startUrl);
    await expect(graph(page)).toBeVisible();
    await expect(page.getByLabel("View mode")).toHaveValue("unlock");
    await expect(page.locator(".statusbar .badge")).toHaveText("unlocked");
  });

  await timed(testInfo, "unlock follows selection", 3_000, async () => {
    await page.getByRole("button", { name: /UserRepo/ }).first().click();
    await expect(page.getByLabel("View mode")).toHaveValue("unlock");
  });

  await timed(testInfo, "lock ignores selection changes", 3_000, async () => {
    await page.getByLabel("View mode").selectOption("lock");
    await expect(page.getByLabel("View mode")).toHaveValue("lock");
    await expect(page.locator(".statusbar .badge")).toHaveText("locked");
    await expect(page.locator(".code-graph-node")).not.toHaveCount(0);

    const nodeCount = await page.locator(".code-graph-node").count();
    await page.getByRole("button", { name: /main/ }).first().click();
    await expect(page.locator(".code-graph-node")).toHaveCount(nodeCount);
    await expect(page.getByLabel("View mode")).toHaveValue("lock");
  });

  await timed(testInfo, "unlock resumes following the selection", 3_000, async () => {
    await page.getByLabel("View mode").selectOption("unlock");
    await expect(page.getByLabel("View mode")).toHaveValue("unlock");
    await expect(page.locator(".statusbar .badge")).toHaveText("unlocked");

    await page.getByRole("button", { name: /UserRepo/ }).first().click();
    await expect(page.getByLabel("View mode")).toHaveValue("unlock");
  });

  finishPageIssues(issues, testInfo);
});

test("clearing the active node returns unlock to the project root", async ({
  page,
}, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await expect(page.getByLabel("View mode")).toHaveValue("unlock");

  await page.locator(".graph-svg").dispatchEvent("click");
  await expect(page).toHaveURL(/\?path=demo\/\/$/);
  await expect(page.getByLabel("Path bar")).toHaveValue("demo");
  await expect(page.getByLabel("View mode")).toHaveValue("unlock");
  await expect(page.getByRole("group", { name: /Call graph for all entries/ })).toBeVisible();

  finishPageIssues(issues, testInfo);
});

test("a path commit leaves lock by target scope", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await page.getByRole("button", { name: /UserRepo/ }).first().click();
  await page.getByLabel("View mode").selectOption("lock");
  await expect(page.getByLabel("View mode")).toHaveValue("lock");
  await expect(page.getByLabel("Neighborhood depth")).toHaveValue("");

  await page.getByLabel("Path bar").click();
  const entry = page.getByRole("combobox", { name: "Path bar" });
  await entry.press("Control+A");
  await entry.pressSequentially("demo//src/nope.ts#Nope");
  await entry.press("Enter");
  await expect(page.getByLabel("View mode")).toHaveValue("lock");

  await entry.press("Control+A");
  await entry.pressSequentially("demo//");
  await entry.press("Enter");
  await expect(page.getByLabel("View mode")).toHaveValue("unlock");
  await expect(page.locator(".statusbar .badge")).toHaveText("unlocked");

  finishPageIssues(issues, testInfo);
});

test("the project root is unlocked full and lock needs an active node", async ({
  page,
}, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto("/?path=demo//");
  await expect(graph(page)).toBeVisible();
  await expect(page.getByLabel("View mode")).toHaveValue("unlock");
  await expect(page.locator(".statusbar .badge")).toHaveText("unlocked");
  await expect(
    page.getByLabel("View mode").locator('option[value="lock"]'),
  ).not.toHaveAttribute("disabled", "");

  await page.getByLabel("View mode").selectOption("lock");
  await expect(page.getByLabel("View mode")).toHaveValue("lock");
  await expect(page.locator(".statusbar .badge")).toHaveText("lock pending");

  await page.locator(".code-graph-node").first().click();
  await expect(page.locator(".statusbar .badge")).toHaveText("locked");

  finishPageIssues(issues, testInfo);
});

test("Ctrl+C leaves selected text to the browser", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await page.getByRole("button", { name: "MDjson panel" }).click();
  const raw = page.locator(".ai-raw");
  await expect(raw).toContainText("UserRepo");
  await raw.getByText("UserRepo").first().dblclick();
  await page.keyboard.press("Control+C");

  // The app-level copy action would write a transient "Copied ..." notice.
  await expect(page.locator(".statusbar")).not.toContainText("Copied");
  finishPageIssues(issues, testInfo);
});

test("granularity and treeBy support flat and grouped file cards", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await expect(page.getByLabel("Node granularity")).toHaveValue("symbol");
  await expect(page.getByLabel("Tree by")).toHaveValue("none");

  await page.getByLabel("Tree by").selectOption("directory");
  await expect(page.locator(".code-graph-folder").first()).toBeVisible();
  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);

  await page.getByLabel("Node granularity").selectOption("file");
  await page.getByLabel("Tree by").selectOption("directory");
  await expect(page.getByLabel("Node granularity")).toHaveValue("file");
  await expect(page.getByLabel("Tree by")).toHaveValue("directory");
  await expect(page.locator(".code-graph-folder").first()).toBeVisible();
  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);
  await page.locator(".code-graph-node").first().click();
  await expect(page.getByLabel("Path bar")).not.toHaveValue(/#/);

  await page.reload();
  await expect(page.getByLabel("Node granularity")).toHaveValue("file");
  await expect(page.getByLabel("Tree by")).toHaveValue("directory");
  await expect(page.locator(".code-graph-folder").first()).toBeVisible();

  await page.getByLabel("Tree by").selectOption("none");
  await expect(page.locator(".code-graph-folder")).toHaveCount(0);
  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);

  finishPageIssues(issues, testInfo);
});

test("lock does not erase depth memory across refresh", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();

  await page.getByLabel("Neighborhood depth").fill("2");
  await page.getByLabel("Neighborhood depth").press("Enter");
  await page.getByLabel("View mode").selectOption("lock");
  await page.locator(".code-graph-node").first().click();
  await expect(page.getByLabel("View mode")).toHaveValue("lock");
  await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");

  await page.reload();
  await expect(graph(page)).toBeVisible();
  // Lock is runtime-only; storage restores unlock, but the depth setting must
  // not be destroyed by entering lock.
  await expect(page.getByLabel("View mode")).toHaveValue("unlock");
  await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");

  finishPageIssues(issues, testInfo);
});

test("MDjson puts its format switch next to the close button", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await page.getByRole("button", { name: "MDjson panel" }).click();

  const panel = page.getByRole("complementary", { name: "MDjson" });
  await expect(panel).toBeVisible();
  await expect(panel.locator(".panel-head .ai-modes")).toBeVisible();
  await expect(panel.locator(".ai-body .ai-modes")).toHaveCount(0);
  await expect(panel.locator(".panel-head .sub")).toHaveCount(0);
  await expect(panel.locator(".panel-head-actions > .icon-button")).toHaveAttribute("aria-label", "Close MDjson");

  finishPageIssues(issues, testInfo);
});
