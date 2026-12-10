import { defineConfig, devices } from "@playwright/test";

const iphone = devices["iPhone 14"];

// Phone-width shots for public/how-to. Chromium keeps this off the WebKit install.
// deviceScaleFactor 2 keeps the files smaller than the device's native 3x.
export default defineConfig({
  testDir: "scripts",
  testMatch: "howto-screenshots.spec.ts",
  timeout: 240_000,
  workers: 1,
  use: {
    ...iphone,
    browserName: "chromium",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "light",
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:3000/api/health",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      MAD_ACORNS_IDEAS_FIXTURE: "1",
      MAD_ACORNS_SHAPE_FIXTURE: "1",
      MAD_ACORNS_STYLE_FIXTURE: "1",
      MAD_ACORNS_POST_FIXTURE: "1",
      // Real practice photo for AI drafts. Off for the other browser tests.
      MAD_ACORNS_HOWTO_PICTURE: "1",
      MAD_ACORNS_EDIT_FIXTURE: "1",
    },
  },
});
