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
    role: document.activeElement?.getAttribute("role"),
    id: (document.activeElement as HTMLElement | null)?.dataset?.nodeId ?? "",
  }));
  expect(focused.role).toBe("button");
  expect(focused.id).not.toBe("");
  await page.keyboard.press("Enter");
  await expect(page.locator(`.code-graph-card[data-node-id="${focused.id}"]`)).toHaveAttribute(
    "data-relation",
    "active",
  );

  // Middle-button pan starts on a card and moves the camera without selecting
  // the card under the pointer at mouseup.
  const selectedBeforeDrag = await page.locator(".code-graph-card.is-selected").getAttribute("data-node-id");
  const dragCard = page.locator(`.code-graph-card[data-node-id="${focused.id}"]`);
  const box = await dragCard.boundingBox();
  expect(box).toBeTruthy();
  const panBefore = await page.locator(".graph-viewport").getAttribute("transform");
  await page.evaluate(() => {
    (window as unknown as { __middlePrevented: boolean | null }).__middlePrevented = null;
    document.addEventListener(
      "mousedown",
      (event) => {
        if (event.button !== 1) return;
        setTimeout(() => {
          (window as unknown as { __middlePrevented: boolean | null }).__middlePrevented =
            event.defaultPrevented;
        });
      },
      true,
    );
  });
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down({ button: "middle" });
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __middlePrevented: boolean | null }).__middlePrevented,
      ),
    )
    .toBe(false);
  await page.mouse.move(box!.x + box!.width / 2 + 70, box!.y + box!.height / 2 + 30, { steps: 5 });
  await page.mouse.up({ button: "middle" });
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

test("left drag pans only from blank canvas and keeps card text selectable", async ({
  page,
}, testInfo) => {
  const issues = watchPage(page, testInfo);
  await page.goto(startUrl);
  await expect(graph(page)).toBeVisible();
  await expect(page.locator(".graph-stage")).toHaveAttribute("aria-busy", "false");

  const viewport = page.locator(".graph-viewport");
  const svg = page.locator(".graph-svg");
  const svgBox = await svg.boundingBox();
  expect(svgBox).toBeTruthy();
  const blank = { x: svgBox!.x + svgBox!.width - 12, y: svgBox!.y + 12 };
  const panBefore = await viewport.getAttribute("transform");
  await page.mouse.move(blank.x, blank.y);
  await page.mouse.down();
  await page.mouse.move(blank.x - 80, blank.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => viewport.getAttribute("transform")).not.toBe(panBefore);

  const card = page.locator(".code-graph-card").first();
  const cardBox = await card.boundingBox();
  expect(cardBox).toBeTruthy();
  const held = await viewport.getAttribute("transform");
  await page.mouse.move(cardBox!.x + cardBox!.width / 2, cardBox!.y + cardBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(cardBox!.x + cardBox!.width / 2 + 80, cardBox!.y + cardBox!.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => viewport.getAttribute("transform")).toBe(held);

  const selectedBefore = await page
    .locator(".code-graph-card.is-selected")
    .getAttribute("data-node-id");
  const name = card.locator(".code-graph-card-name");
  await expect(name).toHaveCSS("cursor", "text");
  const nameBox = await name.boundingBox();
  expect(nameBox).toBeTruthy();
  await page.mouse.move(nameBox!.x + 1, nameBox!.y + nameBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(nameBox!.x + nameBox!.width - 1, nameBox!.y + nameBox!.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).not.toBe("");
  await expect(page.locator(".code-graph-card.is-selected")).toHaveAttribute(
    "data-node-id",
    selectedBefore ?? "",
  );

  // A selection that starts in one card must not spill into another card.
  const other = page.locator(".code-graph-card").nth(1);
  const otherName = other.locator(".code-graph-card-name");
  const otherText = (await otherName.textContent())?.trim() ?? "";
  const otherBox = await otherName.boundingBox();
  expect(otherBox).toBeTruthy();
  await page.mouse.move(nameBox!.x + 1, nameBox!.y + nameBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(otherBox!.x + otherBox!.width / 2, otherBox!.y + otherBox!.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  const spill = await page.evaluate(() => window.getSelection()?.toString() ?? "");
  expect(spill).not.toBe("");
  expect(spill).not.toContain(otherText);
  await expect(page.locator(".code-graph-card.is-selected")).toHaveAttribute(
    "data-node-id",
    selectedBefore ?? "",
  );

  // Releasing the pointer outside the graph must not pull the status bar in.
  const statusBox = await page.locator(".statusbar").boundingBox();
  expect(statusBox).toBeTruthy();
  await page.mouse.move(nameBox!.x + 1, nameBox!.y + nameBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(statusBox!.x + statusBox!.width / 2, statusBox!.y + statusBox!.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  const contained = await page.evaluate(() => window.getSelection()?.toString() ?? "");
  expect(contained).not.toBe("");
  expect(contained).not.toContain("nodes");
  expect(contained).not.toContain(otherText);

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
