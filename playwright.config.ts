import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:3000/api/health",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      // Browser tests never call OpenRouter. The dev server substitutes canned ideas.
      MAD_ACORNS_IDEAS_FIXTURE: "1",
      // Browser tests never call OpenRouter. The dev server substitutes a canned brief.
      MAD_ACORNS_SHAPE_FIXTURE: "1",
      // Browser tests never call OpenRouter. The dev server substitutes a canned style.
      MAD_ACORNS_STYLE_FIXTURE: "1",
      // Browser tests never call OpenRouter. The dev server substitutes a canned post.
      MAD_ACORNS_POST_FIXTURE: "1",
      // Browser tests never call OpenRouter. The test-edits page substitutes canned pictures.
      MAD_ACORNS_EDIT_FIXTURE: "1",
    },
  },
});
