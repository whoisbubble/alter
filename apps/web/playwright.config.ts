import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  timeout: 90000,
  workers: 1,
  expect: { timeout: 12000 },
  use: {
    baseURL: process.env.TEST_ORIGIN || "http://localhost:3000",
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
  },
});
