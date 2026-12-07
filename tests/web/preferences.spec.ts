import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

test("view preferences keep their values while the user switches controls", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await timed(testInfo, "load and set depth", 4_000, async () => {
    await page.goto("/?path=demo//src/features.ts%23useAlias");
    await expect(page.getByRole("group", { name: /Call graph for/ })).toBeVisible();
    await page.getByLabel("Neighborhood depth").fill("2");
    await page.getByLabel("Neighborhood depth").press("Enter");
  });

  await timed(testInfo, "other controls do not erase depth", 3_000, async () => {
    await page.getByLabel("Layout algorithm").selectOption("force");
    await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");
    await page.getByLabel("Edge direction").selectOption("callers");
    await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");
    await page.getByLabel("Node granularity").selectOption("file");
    await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");
    await page.getByLabel("Tree by").selectOption("directory");
    await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");
  });

  await timed(testInfo, "path-bar focus is not a commit", 2_000, async () => {
    const graphBefore = await page.evaluate(() => {
      const state = (window as unknown as { codeGraph: { current: { graph: unknown } } }).codeGraph;
      (window as unknown as { __codeGraphBefore: unknown }).__codeGraphBefore = state.current.graph;
      return state.current.graph;
    });
    await page.getByLabel("Path bar").click();
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");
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
    await expect(page.getByLabel("Neighborhood depth")).toHaveValue("2");
    await expect(page.getByLabel("Layout algorithm")).toHaveValue("force");
    await expect(page.getByLabel("Edge direction")).toHaveValue("callers");
    await expect(page.getByLabel("Node granularity")).toHaveValue("file");
    await expect(page.getByLabel("Tree by")).toHaveValue("directory");
  });

  finishPageIssues(issues, testInfo);
});
