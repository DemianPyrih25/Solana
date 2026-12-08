import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "@before/db",
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
