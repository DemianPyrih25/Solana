import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

export default defineProject({
  resolve: {
    // Mirror tsconfig "paths" so route handlers (which import "@/…") load in tests.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    name: "@before/web",
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Server tests boot in-memory PGlite (3–4 s for the first test of a file when idle); under a busy
    // machine that crossed vitest's 5 s default and failed at random. Generous limits, same assertions.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
