import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Database isolation runs via `npm run test:rls` and needs a local stack.
    include: ["src/**/*.test.mjs", "src/**/*.test.ts"],
  },
});
