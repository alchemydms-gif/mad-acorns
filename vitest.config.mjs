import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@": path.join(root, "src") },
  },
  test: {
    environment: "node",
    // Database isolation runs via `npm run test:rls` and needs a local stack.
    include: ["src/**/*.test.mjs", "src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
