import { defineConfig } from "vitest/config";

// Root config: `pnpm test:all` runs every workspace project in one process.
// Each package also runs on its own via `pnpm -r test` (its local vitest.config.ts).
export default defineConfig({
  test: {
    projects: ["packages/*", "apps/web", "tools"],
  },
});
