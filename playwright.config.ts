import { defineConfig, devices } from "@playwright/test";

const UPDATES = "**/updates.spec.ts";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/start-image.ts",
  fullyParallel: true,
  // The tests measure sound to within milliseconds. More pages at once would slow each other down.
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  // No retries: a test that only sometimes passes has to be fixed.
  retries: 0,
  reporter: process.env.CI
    ? [["list"], ["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    // Both of these record the screen at a small size, which would be forced onto the film.
    trace: process.env.FILM ? "off" : "retain-on-failure",
    video: process.env.FILM ? "off" : "retain-on-failure",
  },
  projects: [
    { name: "app", testIgnore: UPDATES, use: { ...devices["Desktop Chrome"] } },
    // These install a whole server. That's a lot of work for the machine, and would disturb
    // the tests that measure sound, so they wait until those are done.
    {
      name: "updates",
      testMatch: UPDATES,
      dependencies: ["app"],
      timeout: 90_000,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
