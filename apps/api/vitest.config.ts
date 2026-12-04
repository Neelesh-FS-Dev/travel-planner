import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Integration tests share one Postgres database, so files run one at a time.
    fileParallelism: false,
    pool: "forks",
    testTimeout: 20_000,
    hookTimeout: 60_000,
    coverage: { provider: "v8", include: ["src/domain/**", "src/providers/http.ts", "src/cache.ts"] },
  },
});
