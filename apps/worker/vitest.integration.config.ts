import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    testTimeout: 180_000,
    // The files share one database and each runs migrations first. In parallel, two files racing a fresh
    // database fail with duplicate type and table errors, so they run one at a time.
    fileParallelism: false,
  },
});
