import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("a workspace HTML renderer keeps the foreignObject node branch", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  let stubbed = false;
  await page.route(/\/api\/file\?import&path=.*code-graph\.config\.mjs/, (route) => {
    stubbed = true;
    return route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `
        export function renderNodeHtml({ node }) {
          return '<div class="node-card"><strong class="node-card-name">' + node.name + '</strong></div>';
        }
        export function renderNodeText() { return ''; }
      `,
    });
  });

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  expect(stubbed, "renderer stub must be exercised").toBe(true);

  await expect(page.locator(".code-graph-card")).toHaveCount(0);
  await expect(page.locator(".code-graph-node-foreign")).toHaveCount(4);
  await expect(page.locator(".code-graph-node-html .node-card")).toHaveCount(4);
  await expect(page.locator(".code-graph-node-html .node-card").first()).toBeVisible();

  await page.locator(".code-graph-node").first().click();
  await expect(page.locator(".code-graph-node.is-selected")).toHaveCount(1);
  await expect(page.locator(".code-graph-node.is-selected .node-card")).toBeVisible();

  finishPageIssues(issues, testInfo);
});
