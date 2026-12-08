import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "@before/phoenix",
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
