import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "@before/tools",
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
