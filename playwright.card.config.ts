import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.CODE_GRAPH_CARD_TEST_PORT || "5175");

export default defineConfig({
  testDir: "./tests/card",
  outputDir: "test-results/card",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}`,
  },
  webServer: {
    command: "bun run web",
    url: `http://127.0.0.1:${port}/`,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
    env: {
      CBM_AUTOSTART: "0",
      VITE_SOURCE: "cbm",
      VITE_CONFIG_WRITE: "0",
      WEB_HOST: "127.0.0.1",
      WEB_PORT: String(port),
    },
  },
});
