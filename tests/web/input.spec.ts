import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { finishPageIssues, timed, watchPage } from "../e2e/support";

const repo = fileURLToPath(new URL("../..", import.meta.url));

test("missing file shows + and can be created then deleted", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo, { ignoreConsole: [/api\/file/] });
  const dir = mkdtempSync(join(repo, ".cg-input-"));
  const file = join(dir, "code-graph.config.jsonc");

  try {
    await timed(testInfo, "show missing file", 4_000, async () => {
      await page.goto(`/input?path=${file}`);
      await expect(page.locator(".config-dir")).toHaveText(`${dir}/`);
      await expect(page.getByRole("button", { name: "Create file" })).toBeVisible();
      await expect(page.getByText("This path does not exist")).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toBeDisabled();
    });

    await page.route("**/api/file**", async (route) => {
      if (["POST", "DELETE"].includes(route.request().method())) {
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      await route.continue();
    });

    await timed(testInfo, "create file", 3_000, async () => {
      const create = page.getByRole("button", { name: "Create file" });
      await create.click();
      await expect(create).toHaveAttribute("aria-busy", "true");
      await expect(create.locator(".config-spinner")).toBeVisible();
      await expect(page.locator(".cm-content")).toBeVisible();
      await expect(page.locator(".cm-content")).toContainText("backends");
      await expect(page.locator(".config-status-inline")).toContainText("Created");
      await expect(page.locator(".config-editor")).toHaveClass(/flash-ok/);
    });

    await timed(testInfo, "save file", 3_000, async () => {
      const save = page.getByRole("button", { name: "Save" });
      await save.click();
      await expect(save).toHaveAttribute("aria-busy", "true");
      await expect(save.locator(".config-spinner")).toBeVisible();
      await expect(page.locator(".config-status-inline")).toContainText("Saved");
      await expect(save).toHaveAttribute("aria-busy", "false");
      await expect(save).toHaveClass(/flash-ok/);
    });

    await timed(testInfo, "delete file", 3_000, async () => {
      const remove = page.getByRole("button", { name: "Delete" });
      page.once("dialog", (dialog) => dialog.accept());
      await remove.click();
      await expect(remove).toHaveAttribute("aria-busy", "true");
      await expect(remove.locator(".config-spinner")).toBeVisible();
      await expect(page.getByRole("button", { name: "Create file" })).toBeVisible();
      await expect(page.locator(".config-status-inline")).toContainText("Deleted");
      await expect(page.locator(".config-status-inline")).not.toContainText("code-graph.config.jsonc");
      await expect(remove).toHaveClass(/flash-ok/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  finishPageIssues(issues, testInfo);
});

test("creating under a missing parent fails like non-recursive mkdir", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo, { ignoreConsole: [/api\/file/] });
  const parent = join(repo, `.cg-missing-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const file = join(parent, "code-graph.config.jsonc");

  try {
    await page.goto(`/input?path=${file}`);
    await page.getByRole("button", { name: "Create file" }).click();
    await expect(page.getByText(/Parent directory does not exist/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Create file" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create file" })).toHaveClass(/flash-error/);
    await expect(page.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(existsSync(parent)).toBe(false);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }

  finishPageIssues(issues, testInfo);
});

test("non-config workspace files are rejected", async ({ page }, testInfo) => {
  const issues = watchPage(page, testInfo, { ignoreConsole: [/api\/file/] });
  const file = `${repo}/README.md`;

  await page.goto(`/input?path=${file}`);
  await expect(page.getByText(/only code-graph\.config\.\* files are allowed/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create file" })).toHaveCount(0);

  const response = await page.request.post("/api/file", {
    data: { path: file, content: "changed" },
  });
  expect(response.status()).toBe(403);
  const deleted = await page.request.delete(`/api/file?path=${encodeURIComponent(file)}`);
  expect(deleted.status()).toBe(403);
  finishPageIssues(issues, testInfo);
});
