import type { Page } from "@playwright/test";
import { type Armonic, MOVABLE_CLOCK, startArmonic } from "./armonic";
import { caption, fastForward, look } from "./film";
import { test as base, expect } from "./fixtures";
import { standInLaptop } from "./laptop";
import { buildDates } from "./machine";
import { showCores, showHistory } from "./proof";
import { addSong, chooseFolder, openSongs, silence, song } from "./songs-page";
import { CRASHES, type Laptop, startLaptop } from "./throwaway-laptop";

const test = base.extend<{ laptopLogs: undefined }, { armonic: Armonic; laptop: Laptop }>({
  armonic: [
    async ({ browser }, use) => {
      const armonic = await startArmonic({
        ...{ allowed: true, runFirst: MOVABLE_CLOCK, forOthers: true },
      });
      try {
        const page = await browser.newPage();
        await page.goto(`${armonic.url}/settings`);
        await chooseFolder(page, "armonic/stems");
        await page.close();
        await use(armonic);
      } finally {
        await armonic.remove();
      }
    },
    { scope: "worker" },
  ],
  laptop: [
    async ({ armonic }, use) => {
      const laptop = await startLaptop(armonic.url);
      try {
        await laptop.release("1");
        await use(laptop);
      } finally {
        await laptop.remove();
      }
    },
    // It has to be ready before the film begins, not only when a test asks for it.
    { scope: "worker", auto: true, timeout: 180_000 },
  ],
  baseURL: async ({ armonic }, use) => use(armonic.url),
  laptopLogs: [
    async ({ laptop }, use, testInfo) => {
      await use(undefined);
      if (testInfo.status !== testInfo.expectedStatus) {
        console.log(await laptop.logs());
      }
    },
    { auto: true },
  ],
});
// The tests follow each other on the same laptop.
test.describe.configure({ mode: "serial" });
// A small window, so that the text is large enough to read in the film. It fits two songs.
test.use({
  viewport: { width: 960, height: 540 },
  // On Linux, switching the throwaway laptop off or on changes the network of this computer too,
  // and Chrome then drops the page's request for news.
  expectedProblems: [/Failed to load resource: net::ERR_NETWORK_CHANGED/],
});

const notice = (page: Page) => page.getByRole("complementary", { name: "Laptop" });
const [ISOLATING, WRITING] = ["Isolating the piano", "Writing down the notes"];

/** The worker asks for work every five seconds. */
const isBusyWith = (page: Page, title: string, step: string) =>
  expect(song(page, title)).toContainText(step, { timeout: 20_000 });

test("Once I've installed the worker by following written steps, it starts by itself together with Docker Desktop", async ({
  page,
  armonic,
  laptop,
}) => {
  await openSongs(page);
  await addSong(page, silence("Night train.wav", 2), "Solo piano");
  await expect(notice(page)).toContainText("Waiting for the laptop");
  await look(page);
  await caption(page, "The worker gets installed on a laptop, with the real files");
  await laptop.install("Kitchen laptop");
  await isBusyWith(page, "Night train", WRITING);
  await expect(notice(page)).toHaveCount(0);
  await look(page);

  await caption(page, "The laptop is switched off in the middle of the song");
  await laptop.switchOff();
  await armonic.moveClock(31);
  await expect(notice(page)).toContainText("Waiting for the laptop");
  await look(page);

  await caption(page, "The laptop is switched on again. Only Docker starts");
  await laptop.switchOn();
  await isBusyWith(page, "Night train", WRITING);
  await expect(notice(page)).toHaveCount(0);
  await look(page);
  await laptop.finishStep();
  await expect(song(page, "Night train")).toContainText("Done");
  await look(page);
});

test("I give each laptop a name when I install the worker, and see which one is working on a song", async ({
  page,
  armonic,
  laptop,
}) => {
  await laptop.uninstall();
  await openSongs(page);
  await addSong(page, silence("Blue hour.wav", 2), "Solo piano");
  await fastForward(page, "The worker gets installed, with the name “Café laptop”", async () => {
    await laptop.install("Café laptop");
    await isBusyWith(page, "Blue hour", `${WRITING} on Café laptop`);
  });
  await look(page);

  await caption(page, "The next song goes to another laptop, “Old laptop”");
  const other = standInLaptop(armonic.url, { name: "Old laptop" });
  await addSong(page, silence("First light.wav", 2), "Solo piano");
  await other.takeStep();
  await isBusyWith(page, "First light", `${WRITING} on Old laptop`);
  await isBusyWith(page, "Blue hour", `${WRITING} on Café laptop`);
  await look(page);

  const prepared = Buffer.from("Prepared");
  await other.finishStep({ "piano.flac": prepared, "piano.mid": prepared });
  await expect(song(page, "First light")).toContainText("Done");
  await laptop.finishStep();
  await expect(song(page, "Blue hour")).toContainText("Done");
});

test("The worker updates itself after a merge, but never in the middle of a song", async ({
  page,
  laptop,
}) => {
  const { length: before } = await laptop.history();
  await openSongs(page);
  await addSong(page, silence("Evening walk.wav", 2), "A mix");
  await addSong(page, silence("Morning walk.wav", 2), "Solo piano");
  await isBusyWith(page, "Evening walk", ISOLATING);

  await caption(page, "Version 2 is merged while version 1 is busy with a song");
  await laptop.release("2");
  await laptop.waitForMessage("Version 2 waits until the song is over");
  await caption(page, "The laptop has downloaded version 2, but it waits");
  await isBusyWith(page, "Evening walk", ISOLATING);
  await laptop.finishStep();
  // The second step belongs to the same song, so that's no moment for an update either.
  await isBusyWith(page, "Evening walk", WRITING);
  await look(page);
  expect(await laptop.updaterLog()).not.toContain("Installing version 2");
  await laptop.finishStep();
  await expect(song(page, "Evening walk")).toContainText("Done");

  await laptop.waitForMessage("Version 2 runs");
  await caption(page, "The song is done, so version 2 gets installed before the next one");
  await isBusyWith(page, "Morning walk", WRITING);
  await laptop.finishStep();
  await expect(song(page, "Morning walk")).toContainText("Done");
  await look(page);
  const history = (await laptop.history()).slice(before);
  expect(history.map((line) => line.replace(/^\S+ /, ""))).toEqual([
    "Version 1 isolates the piano",
    "Version 2 waits until the song is over",
    "Version 1 writes down the notes",
    "Installing version 2",
    "Version 2 runs",
    "Version 2 writes down the notes",
  ]);
  await showHistory(page, history);
  // Old versions don't fill the disk.
  await expect.poll(laptop.versions).toEqual(["2"]);

  // The laptop only installs newer versions, so every version needs a date of its own.
  const { first, second } = await buildDates("worker");
  expect(second).toBeGreaterThan(first);
});

test("I can keep using my laptop while it works on a song, because the worker leaves one of the four processor cores free", async ({
  page,
  laptop,
}) => {
  await openSongs(page);
  await laptop.setGreedy(true);
  await addSong(page, silence("Hard work.wav", 2), "Solo piano");
  await isBusyWith(page, "Hard work", WRITING);
  await caption(page, "For this song, the worker tries to use eight cores at once");
  let cores = { each: [Number.NaN], average: Number.NaN };
  await fastForward(page, "Measuring how many it really gets", async () => {
    cores = await laptop.coresUsed(10);
  });
  console.log(`Cores in use: ${cores.average.toFixed(2)}`);
  // Less would mean that it wasn't greedy, and then its limit wouldn't matter.
  expect(cores.average).toBeGreaterThan(2.5);
  expect(cores.average).toBeLessThan(3.05);

  await laptop.setGreedy(false);
  await laptop.finishStep();
  await expect(song(page, "Hard work")).toContainText("Done");
  await showCores(page, cores);
});

test("If a new version of the worker doesn't start, the previous one goes on", async ({
  page,
  laptop,
}) => {
  const { length: before } = await laptop.history();
  await openSongs(page);
  await caption(page, "Version 3 is broken on purpose");
  await laptop.release("3", { command: CRASHES });
  await laptop.waitForMessage("Version 2 is back");
  expect(await laptop.updaterLog()).toContain("Something is wrong");
  await addSong(page, silence("Rainy day.wav", 2), "Solo piano");
  await isBusyWith(page, "Rainy day", WRITING);
  await caption(page, "Version 2 is back, and works on the next song");
  await laptop.finishStep();
  await expect(song(page, "Rainy day")).toContainText("Done");
  expect(await laptop.diary()).toMatch(/Version 2 writes down the notes$/);
  expect((await laptop.updaterLog()).split("Installing version 3")).toHaveLength(2);

  await laptop.release("4");
  await laptop.waitForMessage("Version 4 runs");
  await caption(page, "Version 4 works, so it gets installed");
  await showHistory(page, (await laptop.history()).slice(before));
});

test("A version of the worker that didn't come from an approved change isn't installed", async ({
  page,
  laptop,
}) => {
  const { length: before } = await laptop.history();
  await openSongs(page);
  await caption(page, "Someone publishes version 5 without approval");
  await laptop.release("5", { signed: false });
  await laptop.waitForMessage(
    "Version 5 isn't installed, because its signature couldn't be confirmed",
  );
  await caption(page, "Someone publishes the old version 2 again");
  await laptop.makeLatest("2");
  await laptop.waitForMessage("Version 2 isn't installed, because it isn't newer than version 4");

  // The same while there's no worker whose version could be compared.
  await caption(page, "The worker disappears, and can't start for a moment");
  await laptop.loseWorker();
  const attempts = async () => (await laptop.updaterLog()).split("It didn't start properly").length;
  await expect.poll(attempts, { timeout: 40_000 }).toBeGreaterThan(2);
  await laptop.bringSettingsBack();
  await addSong(page, silence("Quiet night.wav", 2), "Solo piano");
  await isBusyWith(page, "Quiet night", WRITING);
  await laptop.finishStep();
  await expect(song(page, "Quiet night")).toContainText("Done");
  expect(await laptop.diary()).toMatch(/Version 4 writes down the notes$/);
  // Once was right, when it was new.
  expect((await laptop.updaterLog()).split("Installing version 2")).toHaveLength(2);
  await caption(page, "The laptop refuses both, and version 4 goes on");
  await showHistory(page, (await laptop.history()).slice(before));
});
