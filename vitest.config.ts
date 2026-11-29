import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Los specs de Playwright viven en e2e/ y los ejecuta `npm run test:e2e`.
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
