import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { compare, inWords, shortcomings } from "./accuracy";
import { type Armonic, startArmonic } from "./armonic";
import { fastForward, look } from "./film";
import { test as base, expect } from "./fixtures";
import { readMidi } from "./midi";
import { showCores, showNotes, showSum } from "./proof";
import { addSong, chooseFolder, openSongs, save, song } from "./songs-page";
import { sumOf } from "./sum";
import { startWorker } from "./worker";

/** Ten seconds of music that were written for this, once with a band and once without. */
const MIX = { title: "Ten Seconds (mix)", file: "tests/songs/known-mix.flac", kind: "A mix" };
const SOLO = {
  title: "Ten Seconds (solo piano)",
  file: "tests/songs/known-solo.mp3",
  kind: "Solo piano",
};
const known = readMidi(readFileSync("tests/songs/known.mid"));

type Worker = Awaited<ReturnType<typeof startWorker>>;
const test = base.extend<{ workerLog: undefined }, { armonic: Armonic; worker: Worker }>({
  armonic: [
    async ({ browser }, use) => {
      const armonic = await startArmonic({ allowed: true, runFirst: null });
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
  worker: [
    async ({ armonic }, use) => {
      const worker = await startWorker(armonic.url);
      try {
        await use(worker);
      } finally {
        await worker.remove();
      }
    },
    { scope: "worker", auto: true },
  ],
  baseURL: async ({ armonic }, use) => use(armonic.url),
  workerLog: [
    async ({ worker }, use, testInfo) => {
      await use(undefined);
      if (testInfo.status !== testInfo.expectedStatus) {
        console.log(`The worker's log:\n${await worker.log()}`);
      }
    },
    { auto: true },
  ],
});
// The songs go through the models once, and the tests look at different sides of the result.
test.describe.configure({ mode: "serial" });

/** Adds the songs, unless an earlier test has done that, and waits until they're done. */
async function processSongs(page: Page) {
  await openSongs(page);
  for (const { title, file, kind } of [MIX, SOLO]) {
    if ((await song(page, title).count()) === 0) {
      await addSong(page, file, kind);
      await expect(song(page, title)).toBeVisible();
    }
  }
  for (const { title } of [MIX, SOLO]) {
    await expect(song(page, title)).toContainText(/Done|Failed/, { timeout: 240_000 });
    await expect(song(page, title)).toContainText("Done");
  }
}

test("Every PR sends a 10-second clip through the real models on GitHub, from the upload to the finished files. If too many notes are wrong, the PR can't be merged", async ({
  page,
}) => {
  await openSongs(page);
  await addSong(page, MIX.file, MIX.kind);
  await expect(song(page, MIX.title)).toContainText("0:10");
  await expect(song(page, MIX.title)).toContainText("Isolating the piano", { timeout: 30_000 });
  await fastForward(page, "The real models are working", () => processSongs(page));
  await look(page);

  const files = {
    backing: await save(page, MIX.title, "Backing track"),
    piano: await save(page, MIX.title, "Isolated piano"),
    midi: await save(page, MIX.title, "MIDI"),
    solo: await save(page, SOLO.title, "MIDI"),
  };
  for (const { content } of [files.backing, files.piano]) {
    expect(content.toString("latin1", 0, 4)).toBe("fLaC");
  }
  for (const { content } of [files.midi, files.solo]) {
    expect(shortcomings(compare(known, readMidi(content)))).toEqual([]);
  }
});

test("The backing track and the isolated piano add up to exactly the original", async ({
  page,
}) => {
  await processSongs(page);
  const original = readFileSync(MIX.file);
  const backing = (await save(page, MIX.title, "Backing track")).content;
  const piano = (await save(page, MIX.title, "Isolated piano")).content;
  const sum = await sumOf(page, { original, backing, piano });
  expect(sum.moments).toBe(441_000);
  expect(sum.largestDifference).toBe(0);
  // It would be easy to add up if one of them were silent.
  expect(sum.loudness.backing).toBeGreaterThan(-40);
  expect(sum.loudness.piano).toBeGreaterThan(-40);
  await showSum(page, { original, backing, piano }, sum);
});

test("The MIDI file has the right notes at the right time, how hard each one was struck, and the pedal. This is measured with songs made for the purpose, whose notes are known. The pass mark comes from the first measurements, and the owner approves it", async ({
  page,
}) => {
  await processSongs(page);
  const results = [];
  for (const { title, file } of [MIX, SOLO]) {
    const found = readMidi((await save(page, title, "MIDI")).content);
    const accuracy = compare(known, found);
    console.log(`${title}: ${inWords(accuracy)}`);
    expect(shortcomings(accuracy)).toEqual([]);
    results.push({ title, recording: readFileSync(file), known, found, accuracy });
  }
  await showNotes(page, results);
});

test("I can keep using my laptop while it works on a song, because the worker leaves one of the four processor cores free", async ({
  page,
  worker,
}) => {
  await openSongs(page);
  await fastForward(page, "The real models are working", () => processSongs(page));
  const cores = worker.coresUsed(5);
  const most = Math.max(...cores);
  console.log(`Cores in use, for every five seconds: ${cores.map((c) => c.toFixed(2)).join(" ")}`);
  // It really works hard, or else this wouldn't mean anything. Its limit counts for every tenth of
  // a second, so what was measured in between can be a little more.
  expect(most).toBeGreaterThan(2.5);
  expect(most).toBeLessThan(3.1);
  await showCores(page, cores);
});
