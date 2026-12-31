import { defineConfig, devices } from "@playwright/test";

const UPDATES = "**/updates.spec.ts";
const MODELS = "**/models.spec.ts";
const LAPTOP = ["**/laptop.spec.ts", "**/graphics-card.spec.ts"];
const CARD = "**/real-card.spec.ts";
const WEBKIT = "**/webkit.spec.ts";
const SONGS = [
  "**/songs.spec.ts",
  "**/components.spec.ts",
  "**/rename.spec.ts",
  "**/folder.spec.ts",
  "**/processing.spec.ts",
  "**/two-laptops.spec.ts",
  "**/safety.spec.ts",
  "**/study.spec.ts",
  "**/study-sound.spec.ts",
  "**/study-speed.spec.ts",
  "**/phone.spec.ts",
  "**/phone-sound.spec.ts",
  "**/home-screen.spec.ts",
  "**/tour.spec.ts",
];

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
    {
      name: "app",
      testIgnore: [UPDATES, MODELS, WEBKIT, CARD, ...LAPTOP, ...SONGS],
      use: { ...devices["Desktop Chrome"] },
    },
    // Each of these starts an Armonic of its own, and the updates even install a whole server.
    // That's a lot of work for the machine, and would disturb the tests that measure sound, so
    // they wait until those are done.
    {
      name: "songs",
      testMatch: SONGS,
      dependencies: ["app"],
      timeout: 60_000,
      use: { ...devices["Desktop Chrome"] },
    },
    // The engine of Safari, at the size of a phone. That isn't an iPhone, but closer to one.
    {
      name: "webkit",
      testMatch: WEBKIT,
      dependencies: ["songs"],
      timeout: 60_000,
      use: { ...devices["iPhone 13 Pro landscape"] },
    },
    {
      name: "updates",
      testMatch: UPDATES,
      dependencies: ["songs"],
      timeout: 90_000,
      use: { ...devices["Desktop Chrome"] },
    },
    // The real models need the worker's image and minutes of hard work for ten seconds of music,
    // so they have a command of their own: `pnpm test:models`.
    {
      name: "models",
      testMatch: MODELS,
      timeout: 300_000,
      use: { ...devices["Desktop Chrome"] },
    },
    // Installs the worker on a throwaway laptop. That needs the worker's image too, so it's
    // another command of its own: `pnpm test:laptop`. Two of these laptops at once would take
    // processor cores from each other, and one test measures them.
    {
      name: "laptop",
      testMatch: LAPTOP,
      workers: 1,
      timeout: 90_000,
      use: { ...devices["Desktop Chrome"] },
    },
    // The real worker on a real graphics card, for a laptop that has one: `pnpm test:card`. One
    // test after the other, because they share the card.
    {
      name: "card",
      testMatch: CARD,
      workers: 1,
      timeout: 15 * 60_000,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
