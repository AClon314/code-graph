import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("lock keeps the current graph and unlock follows the active node", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load graph", 4_000, async () => {
    await page.goto(startUrl);
    await expect(graph(page)).toBeVisible();
    await expect(page.getByLabel("View mode")).toHaveText("🔒");
    await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "true");
  });

  await timed(testInfo, "lock ignores selection changes", 3_000, async () => {
    await expect(page.locator(".code-graph-node")).not.toHaveCount(0);
    const nodeCount = await page.locator(".code-graph-node").count();
    await page.getByRole("button", { name: /UserRepo/ }).first().click();
    await expect(page.locator(".code-graph-node")).toHaveCount(nodeCount);
    await expect(page.getByLabel("View mode")).toHaveText("🔒");
  });

  await timed(testInfo, "unlock follows selection", 3_000, async () => {
    await page.getByLabel("View mode").click();
    await expect(page.getByLabel("View mode")).toHaveText("🔓");
    await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: /main/ }).first().click();
    await expect(page.getByLabel("Path bar")).toHaveValue("demo//src/main.ts#main");
  });

  finishPageIssues(issues, testInfo);
});

test("clearing the active node returns unlock to the project root", async ({
  page,
}, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await page.getByLabel("View mode").click();
  await expect(page.getByLabel("View mode")).toHaveText("🔓");

  await page.locator(".graph-svg").dispatchEvent("click");
  await expect(page).toHaveURL(/\?path=demo\/\/$/);
  await expect(page.getByLabel("Path bar")).toHaveValue("demo");
  await expect(page.getByLabel("View mode")).toHaveText("🔓");
  await expect(page.getByRole("group", { name: /Call graph for all entries/ })).toBeVisible();

  finishPageIssues(issues, testInfo);
});

test("a path commit leaves lock by target scope", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await expect(page.getByLabel("Both depth")).toHaveValue("");

  await page.getByLabel("Path bar").click();
  const entry = page.getByRole("combobox", { name: "Path bar" });
  await entry.press("Control+A");
  await entry.pressSequentially("demo//src/nope.ts#Nope");
  await entry.press("Enter");
  await expect(page.getByLabel("View mode")).toHaveText("🔒");

  await entry.press("Control+A");
  await entry.pressSequentially("demo//");
  await entry.press("Enter");
  await expect(page.getByLabel("View mode")).toHaveText("🔓");

  finishPageIssues(issues, testInfo);
});

test("the project root stays full while locked", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto("/?path=demo//");
  await expect(graph(page)).toBeVisible();
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "true");

  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);
  const nodesBefore = await page.locator(".code-graph-node").count();
  await page.locator(".code-graph-node").first().click();
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await expect(page.getByRole("group", { name: /Call graph for all entries/ })).toBeVisible();
  await expect(page.locator(".code-graph-node")).toHaveCount(nodesBefore);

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
  await expect(page.getByLabel("Node granularity")).toHaveText("f()");
  await expect(page.getByLabel("Tree by")).toHaveText("🗁");
  await expect(page.getByLabel("Tree by")).toHaveAttribute("aria-pressed", "false");

  await page.getByLabel("Tree by").click();
  await expect(page.locator(".code-graph-folder").first()).toBeVisible();
  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);

  await page.getByLabel("Node granularity").click();
  await expect(page.getByLabel("Node granularity")).toHaveText("📄");
  await expect(page.getByLabel("Node granularity")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Tree by")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".code-graph-folder").first()).toBeVisible();
  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);
  await page.locator(".code-graph-node").first().click();
  await expect(page.getByLabel("Path bar")).not.toHaveValue(/#/);

  await page.reload();
  await expect(page.getByLabel("Node granularity")).toHaveText("📄");
  await expect(page.getByLabel("Tree by")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".code-graph-folder").first()).toBeVisible();

  await page.getByLabel("Tree by").click();
  await expect(page.getByLabel("Tree by")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".code-graph-folder")).toHaveCount(0);
  await expect(page.locator(".code-graph-node")).not.toHaveCount(0);

  finishPageIssues(issues, testInfo);
});

test("lock does not erase depth memory across refresh", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();

  await page.getByLabel("Both depth").fill("2");
  await page.getByLabel("Both depth").press("Enter");
  await page.locator(".code-graph-node").first().click();
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await expect(page.getByLabel("Both depth")).toHaveValue("2");

  await page.reload();
  await expect(graph(page)).toBeVisible();
  // Lock is runtime-only and is the default again after a reload; the depth
  // setting must survive that transition.
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await expect(page.getByLabel("Both depth")).toHaveValue("2");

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

test("lock toggles keep the camera when the lock target is the graph root", async ({
  page,
}, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");
  const camera = page.locator(".graph-viewport");
  const before = await camera.getAttribute("transform");

  await page.getByLabel("View mode").click();
  await expect(page.getByLabel("View mode")).toHaveText("🔓");
  await page.getByLabel("View mode").click();
  await expect(page.getByLabel("View mode")).toHaveText("🔒");
  await page.getByLabel("View mode").click();
  await expect(page.getByLabel("View mode")).toHaveText("🔓");

  await expect.poll(() => camera.getAttribute("transform")).toBe(before);
  finishPageIssues(issues, testInfo);
});
