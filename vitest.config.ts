import { defineConfig } from "vitest/config";
import { stretchCore } from "./stretch-core.ts";

export default defineConfig({
  plugins: [stretchCore()],
  resolve: { tsconfigPaths: true },
  test: { include: ["tests/{unit,packages}/**/*.test.ts"] },
});
