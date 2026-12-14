import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

test("view preferences keep their values while the user switches controls", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load and set depth", 4_000, async () => {
    await page.goto("/?path=demo//src/features.ts%23useAlias");
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
    await page.getByLabel("Both depth").fill("2");
    await page.getByLabel("Both depth").press("Enter");
    await expect(page.getByLabel("Both depth")).toHaveValue("2");
    await expect(page.getByLabel("Both depth")).toHaveAttribute("placeholder", "∞");
    await expect(page.getByLabel("Sync depth")).toHaveAttribute("aria-pressed", "true");
  });

  await timed(testInfo, "other controls do not erase depth", 3_000, async () => {
    const layoutOptions = await page.getByLabel("Layout algorithm").locator("option").allTextContents();
    expect(layoutOptions).toEqual(["↴ layered", "🕸 force", "田 grid"]);
    await page.getByLabel("Layout algorithm").selectOption("force");
    await expect(page.getByLabel("Both depth")).toHaveValue("2");
    await page.getByLabel("Sync depth").click();
    await expect(page.getByLabel("Sync depth")).toHaveAttribute("aria-pressed", "false");
    await page.getByLabel("Caller depth").fill("3");
    await page.getByLabel("Caller depth").press("Enter");
    await page.getByLabel("Callee depth").fill("4");
    await page.getByLabel("Callee depth").press("Enter");
    await expect(page.getByLabel("Caller depth")).toHaveValue("3");
    await expect(page.getByLabel("Callee depth")).toHaveValue("4");
    await page.getByLabel("Node granularity").click();
    await expect(page.getByLabel("Caller depth")).toHaveValue("3");
    await page.getByLabel("Tree by").click();
    await expect(page.getByLabel("Callee depth")).toHaveValue("4");
  });

  await timed(testInfo, "path-bar focus is not a commit", 2_000, async () => {
    const graphBefore = await page.evaluate(() => {
      const state = (window as unknown as { codeGraph: { current: { graph: unknown } } }).codeGraph;
      (window as unknown as { __codeGraphBefore: unknown }).__codeGraphBefore = state.current.graph;
      return state.current.graph;
    });
    await page.getByLabel("Path bar").click();
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Caller depth")).toHaveValue("3");
    await expect(page.getByLabel("Callee depth")).toHaveValue("4");
    expect(
      await page.evaluate(() => {
        const state = (window as unknown as { codeGraph: { current: { graph: unknown } } }).codeGraph;
        return state.current.graph === (window as unknown as { __codeGraphBefore: unknown }).__codeGraphBefore;
      }),
    ).toBe(true);
    expect(graphBefore).toBeTruthy();
  });

  await timed(testInfo, "reload restores all preferences", 3_000, async () => {
    await page.reload();
    await expect(page.getByLabel("Caller depth")).toHaveValue("3");
    await expect(page.getByLabel("Callee depth")).toHaveValue("4");
    await expect(page.getByLabel("Sync depth")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByLabel("Layout algorithm")).toHaveValue("force");
    await expect(page.getByLabel("Node granularity")).toHaveText("📄");
    await expect(page.getByLabel("Tree by")).toHaveAttribute("aria-pressed", "true");
  });

  finishPageIssues(issues, testInfo);
});

test("project config links can use dot-prefixed filenames", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await page.getByRole("button", { name: "Code Graph setup" }).click();

  const setup = page.getByRole("complementary", { name: "Setup" });
  const links = setup.locator(".config-group").first().locator(".config-links .link");
  const dotPrefix = page.getByRole("checkbox", { name: "Use dot-prefixed filenames" });
  await expect(dotPrefix).not.toBeChecked();
  await expect(links.nth(0)).toHaveText("code-graph.config.jsonc");
  await expect(links.nth(1)).toHaveText("code-graph.config.css");
  await expect(links.nth(2)).toHaveText("code-graph.config.mjs");

  await dotPrefix.check();
  await expect(links.nth(0)).toHaveText(".code-graph.config.jsonc");
  await expect(links.nth(1)).toHaveText(".code-graph.config.css");
  await expect(links.nth(2)).toHaveText(".code-graph.config.mjs");

  await page.reload();
  await expect(setup).toBeVisible();
  await expect(dotPrefix).toBeChecked();
  await expect(links.nth(1)).toHaveText(".code-graph.config.css");
  finishPageIssues(issues, testInfo);
});

test("labels preserve the view matrix and MDjson remembers its format", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto("/?path=demo//src/features.ts%23useAlias");
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();

  await page.getByLabel("Both depth").fill("2");
  await page.getByLabel("Both depth").press("Enter");
  await page.getByLabel("Layout algorithm").selectOption("force");
  await page.getByLabel("Metric overlay").selectOption("traffic");
  await page.getByLabel("View mode").click();
  await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "false");
  const pathBefore = await page.getByLabel("Path bar").inputValue();

  const labels = page.locator(".symbol-filter");
  await labels.locator("summary").click();
  await labels.getByRole("checkbox", { name: "function" }).uncheck();
  await expect(page.getByLabel("Both depth")).toHaveValue("2");
  await expect(page.getByLabel("Layout algorithm")).toHaveValue("force");
  await expect(page.getByLabel("Metric overlay")).toHaveValue("traffic");
  await expect(page.getByLabel("View mode")).toHaveAttribute("aria-pressed", "false");
  expect(await page.getByLabel("Path bar").inputValue()).toBe(pathBefore);

  await labels.getByRole("checkbox", { name: "function" }).check();
  await expect(page.getByLabel("Both depth")).toHaveValue("2");
  await expect(page.getByLabel("Layout algorithm")).toHaveValue("force");
  await expect(page.getByLabel("Metric overlay")).toHaveValue("traffic");

  await page.getByRole("button", { name: "MDjson panel" }).click();
  const panel = page.getByRole("complementary", { name: "MDjson" });
  await expect(panel).toBeVisible();
  await expect(panel.locator(".ai-tab")).toHaveText(["Preview", "Raw", "JSON"]);
  await panel.getByRole("button", { name: "Preview" }).click();
  await expect(panel.locator(".ai-preview")).toBeVisible();

  const modes = await panel.locator(".ai-modes").boundingBox();
  const viewSwitch = await page.getByLabel("View mode").boundingBox();
  expect(modes).toBeTruthy();
  expect(viewSwitch).toBeTruthy();
  expect(Math.abs(modes!.height - viewSwitch!.height)).toBeLessThanOrEqual(1);

  await panel.getByRole("button", { name: "Close MDjson" }).click();
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "MDjson panel" }).click();
  await expect(panel.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "true");

  await page.waitForFunction(() =>
    Object.keys(localStorage).some((key) => {
      if (!key.startsWith("code-graph.")) return false;
      try {
        return JSON.parse(localStorage.getItem(key) ?? "{}").ui?.detailMode === "preview";
      } catch {
        return false;
      }
    }),
  );
  await page.reload();
  await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "MDjson" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Both depth")).toHaveValue("2");
  await expect(page.getByLabel("Layout algorithm")).toHaveValue("force");
  await expect(page.getByLabel("Metric overlay")).toHaveValue("traffic");
  expect(await page.getByLabel("Path bar").inputValue()).toBe(pathBefore);

  finishPageIssues(issues, testInfo);
});
