import type { Page } from "@playwright/test";
import { caption, fastForward, look } from "./film";
import { expect } from "./fixtures";
import { standInLaptop } from "./laptop";
import { showHistory } from "./proof";
import { addSong, openSongs, silence, song } from "./songs-page";
import { test } from "./throwaway-laptop";

// The tests follow each other on the same laptop.
test.describe.configure({ mode: "serial" });
test.use({
  hasCard: true,
  // A small window, so that the text is large enough to read in the film. It fits two songs.
  viewport: { width: 960, height: 540 },
  // Like in laptop.spec.ts, switching the laptop off or on changes this computer's network.
  expectedProblems: [/Failed to load resource: net::ERR_NETWORK_CHANGED/],
});

const [ISOLATING, WRITING] = ["Isolating the piano", "Writing down the notes"];
const FAST = "Fast laptop";

const says = (page: Page, title: string, words: string, seconds = 20) =>
  expect(song(page, title)).toContainText(words, { timeout: seconds * 1000 });

test("I can install the worker for the graphics card on a laptop with Linux, following written steps. It starts by itself after a restart, and updates itself like on the first laptop", async ({
  page,
  armonic,
  laptop,
}) => {
  await openSongs(page);
  await addSong(page, silence("Night train.wav", 2), "A mix");
  await fastForward(page, "The worker gets installed, with the files for the card", async () => {
    await laptop.uninstall();
    await laptop.install(FAST);
    await says(page, "Night train", `${ISOLATING} on ${FAST}`);
    await laptop.waitForMessage("Version 1 runs");
    await laptop.waitForStep("Version 1 isolates the piano on the graphics card");
  });
  await look(page);

  await caption(page, "The laptop is switched off in the middle of the song");
  await laptop.switchOff();
  await armonic.moveClock(31);
  const notice = page.getByRole("complementary", { name: "Laptop" });
  await expect(notice).toContainText(`${FAST} is asleep, off or offline`);
  await look(page);
  await fastForward(page, "It's switched on again, and nobody does anything else", async () => {
    await laptop.switchOn();
    await says(page, "Night train", `${ISOLATING} on ${FAST}`);
  });
  await look(page);

  await caption(page, "Version 2 is merged while version 1 is busy with the song");
  await laptop.release("2");
  await laptop.waitForMessage("Version 2 waits until the song is over");
  await laptop.finishStep();
  await says(page, "Night train", `${WRITING} on ${FAST}`);
  await laptop.finishStep();
  await says(page, "Night train", "Done");
  await laptop.waitForMessage("Version 2 runs");
  await addSong(page, silence("Evening walk.wav", 2), "Solo piano");
  await says(page, "Evening walk", `${WRITING} on ${FAST}`);
  await laptop.finishStep();
  await says(page, "Evening walk", "Done");
  await look(page);
  const history = await laptop.history();
  expect(history.map((line) => line.replace(/^\S+ /, ""))).toEqual([
    "Downloading the worker, which can take a few minutes",
    "Installing version 1",
    "Version 1 runs",
    "Version 1 isolates the piano on the graphics card",
    "Version 1 isolates the piano on the graphics card",
    "Version 2 waits until the song is over",
    "Version 1 writes down the notes on the graphics card",
    "Installing version 2",
    "Version 2 runs",
    "Version 2 writes down the notes on the graphics card",
  ]);
  await showHistory(page, history);
});

test("If the driver of the graphics card is missing for a while, the worker starts again once it's back, and still updates itself", async ({
  page,
  laptop,
}) => {
  await laptop.uninstall();
  await laptop.makeLatest("1");
  await laptop.install(FAST);
  await laptop.waitForMessage("Version 1 runs");
  await openSongs(page);
  await caption(page, "The laptop starts without the driver of its card, and version 2 is merged");
  await laptop.loseDriver();
  await laptop.switchOff();
  await laptop.switchOn();
  await laptop.release("2");
  await laptop.waitForMessage("Version 2 didn't start properly");
  await addSong(page, silence("Blue hour.wav", 2), "Solo piano");
  await says(page, "Blue hour", "Waiting");
  await look(page);
  await fastForward(page, "The driver is back, and nobody does anything else", async () => {
    await laptop.bringDriverBack();
    await says(page, "Blue hour", `${WRITING} on ${FAST}`);
    await laptop.waitForStep("writes down the notes on the graphics card");
  });
  await look(page);
  await laptop.finishStep();
  await says(page, "Blue hour", "Done");
  await laptop.waitForMessage("Version 2 runs");
  await look(page);
});

test("When another program needs the graphics card, Armonic leaves it at once, so that the other program isn't disturbed. The other laptop goes on with the song. Once the card is free, Armonic uses it again", async ({
  page,
  armonic,
  laptop,
}) => {
  await laptop.uninstall();
  await laptop.install(FAST);
  await laptop.waitForWorker();
  // From here on, this one asks for work all the time. It gets none while the card is free.
  const slow = standInLaptop(armonic.url, { name: "Slow laptop" });
  const takesOver = slow.takeStep();
  await openSongs(page);
  await addSong(page, silence("Rainy day.wav", 2), "A mix");
  await says(page, "Rainy day", `${ISOLATING} on ${FAST}`);
  await laptop.waitForStep("isolates the piano on the graphics card");
  expect(slow.given).toEqual([]);
  await look(page);

  await caption(page, "Another program begins to use the graphics card");
  const milliseconds = await laptop.useCard(2000);
  console.log(`Armonic has left the card after ${milliseconds} ms`);
  expect(milliseconds).toBeLessThan(1000);
  await takesOver;
  await slow.report(0.1, 5 * 60);
  await says(page, "Rainy day", `${ISOLATING} on Slow laptop`);
  await look(page);
  const recording = Buffer.from("Prepared");
  await slow.finishStep({ "backing.flac": recording, "piano.flac": recording });
  // The other program needs the card for longer than Armonic waits before it looks again.
  await slow.takeStep();
  await slow.finishStep({ "piano.mid": recording });
  expect(slow.given).toEqual(["separate", "transcribe"]);
  await says(page, "Rainy day", "Done");

  await addSong(page, silence("Morning walk.wav", 2), "Solo piano");
  await says(page, "Morning walk", "Waiting");
  await caption(page, "The slow laptop falls asleep. The other program still needs the card");
  // The first test may have moved it by half a minute already.
  await armonic.moveClock(62);
  const notice = page.getByRole("complementary", { name: "Laptop" });
  await expect(notice).toContainText("Slow laptop is asleep, off or offline");
  const reason = `${FAST} is busy: another program needs its graphics card`;
  await expect(notice).toContainText(reason, { timeout: 15_000 });
  await look(page);
  await fastForward(page, "The other program has ended, and the card is free", async () => {
    await laptop.freeCard();
    await says(page, "Morning walk", `${WRITING} on ${FAST}`, 60);
  });
  await look(page);
  await laptop.finishStep();
  await says(page, "Morning walk", "Done");
  // It has left once. After that, it didn't even try until the card was free.
  const left = (await laptop.workerLog()).split("another program needs the graphics card");
  expect(left).toHaveLength(2);
});

test("If the worker is already installed, it can use the graphics card later. The updater then gets the version for it, although that has the same number", async ({
  page,
  laptop,
}) => {
  await laptop.uninstall();
  await laptop.makeLatest("1");
  await laptop.install(FAST, { withCard: false });
  await laptop.waitForMessage("Version 1 runs");
  await openSongs(page);
  await caption(page, "The laptop gets the line for the graphics card in its settings");
  await laptop.addCard();
  await laptop.release("1", { command: "ENV APP_VERSION=1-for-cards" });
  const installed = async () => (await laptop.updaterLog()).split("Version 1 runs").length - 1;
  await expect.poll(installed, { timeout: 30_000 }).toBe(2);
  await addSong(page, silence("Late train.wav", 2), "Solo piano");
  await says(page, "Late train", `${WRITING} on ${FAST}`);
  await laptop.waitForStep("Version 1-for-cards writes down the notes on the graphics card");
  await look(page);
  await laptop.finishStep();
  await says(page, "Late train", "Done");
});
