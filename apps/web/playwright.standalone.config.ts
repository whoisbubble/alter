import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// These tests use no authenticated writes. Their account and job are fixtures.
// Keep testing the standalone bundle separate from the dev server on port 3000.
const origin = "http://127.0.0.1:3103";
export default defineConfig(base, {
  outputDir: "test-quick/standalone",
  testMatch: ["**/appearance.spec.ts", "**/mobile.spec.ts"],
  use: { ...base.use, baseURL: origin },
  webServer: {
    command: `node -e "require('node:fs').cpSync('.next/static','.next/standalone/.next/static',{recursive:true})" && node .next/standalone/server.js`,
    env: { HOSTNAME: "127.0.0.1", PORT: "3103" },
    url: origin,
    reuseExistingServer: false,
  },
});
