import { expect, test } from "@playwright/test";

import { finishPageIssues, watchPage } from "../e2e/support";

const startUrl = "/?path=demo//src/features.ts%23useAlias";
const graph = (page: import("@playwright/test").Page) =>
  page.getByRole("group", { name: /Call graph for/ });

test("standard nodes render as HTML cards and keep keyboard and wheel input", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);

  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();

  const cards = page.locator(".code-graph-card");
  await expect(cards).toHaveCount(4);
  await expect(page.locator(".code-graph-node-foreign")).toHaveCount(0);
  await expect(page.locator(".code-graph-node-html")).toHaveCount(0);

  const card = page.locator('.code-graph-card[data-node-id="demo.src.main.main"]');
  await card.click();
  await expect(card).toHaveAttribute("data-relation", "active");
  await expect(card).toHaveClass(/is-selected/);

  // Native <button> semantics: Tab moves to the next card and Enter activates it.
  await card.focus();
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    id: (document.activeElement as HTMLElement | null)?.dataset?.nodeId ?? "",
  }));
  expect(focused.tag).toBe("BUTTON");
  expect(focused.id).not.toBe("");
  await page.keyboard.press("Enter");
  await expect(page.locator(`.code-graph-card[data-node-id="${focused.id}"]`)).toHaveAttribute(
    "data-relation",
    "active",
  );

  // A pan that starts on a card must move the camera without also selecting
  // the card under the pointer at mouseup.
  const selectedBeforeDrag = await page.locator(".code-graph-card.is-selected").getAttribute("data-node-id");
  const dragCard = page.locator(`.code-graph-card[data-node-id="${focused.id}"]`);
  const box = await dragCard.boundingBox();
  expect(box).toBeTruthy();
  const panBefore = await page.locator(".graph-viewport").getAttribute("transform");
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 70, box!.y + box!.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(() => page.locator(".graph-viewport").getAttribute("transform"))
    .not.toBe(panBefore);
  await expect(page.locator(".code-graph-card.is-selected")).toHaveAttribute(
    "data-node-id",
    selectedBeforeDrag ?? "",
  );

  // A drag suppresses its own click, but must not swallow the next keyboard
  // activation (the pointerup reset must run after the click phase).
  await page.keyboard.press("Tab");
  const afterDragFocus = await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.dataset?.nodeId ?? "",
  );
  expect(afterDragFocus).not.toBe("");
  await page.keyboard.press("Enter");
  await expect(page.locator(".code-graph-card.is-selected")).toHaveAttribute(
    "data-node-id",
    afterDragFocus,
  );

  // The card is inside the zoom surface; wheel events must reach d3-zoom.
  const before = await page.locator(".graph-viewport").getAttribute("transform");
  await page.locator(".code-graph-card").nth(1).hover();
  await page.mouse.wheel(0, -120);
  await expect
    .poll(() => page.locator(".graph-viewport").getAttribute("transform"))
    .not.toBe(before);

  finishPageIssues(issues, testInfo);
});

test("a card click tolerates small pointer jitter", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  // Card keys exist in the grid frame too; wait for the worker layout before
  // measuring screen coordinates.
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");

  const card = page.locator('.code-graph-card[data-relation="direct"]').first();
  const id = await card.getAttribute("data-node-id");
  const box = await card.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 2, box!.y + box!.height / 2 + 1);
  await page.mouse.up();

  await expect(page.locator(".code-graph-card.is-selected")).toHaveAttribute(
    "data-node-id",
    id ?? "",
  );
  finishPageIssues(issues, testInfo);
});
