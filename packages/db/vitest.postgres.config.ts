import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.postgres.test.ts"],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 10_000,
    hookTimeout: 30_000,
    teardownTimeout: 5_000,
  },
});
