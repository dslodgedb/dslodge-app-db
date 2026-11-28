import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["tests/mass/**/*.mass.ts"], fileParallelism: false, testTimeout: 900_000, hookTimeout: 120_000 },
});
