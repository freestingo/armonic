import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { compare, inWords, shortcomings } from "./accuracy";
import { type Armonic, startArmonic } from "./armonic";
import { fastForward, look } from "./film";
import { test as base, expect } from "./fixtures";
import { beginningOf, openFiles, volumesOf } from "./ingredients";
import { readMidi } from "./midi";
import { showNotes, showSum } from "./proof";
import { addSong, chooseFolder, openSongs, save, song } from "./songs-page";
import { button, setVolume } from "./study-page";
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

test("The ten seconds of music that go through the real models on every PR also have to play in the study view, with the original and the MIDI piano together", async ({
  page,
  sound,
}) => {
  await openSongs(page);
  await fastForward(page, "The real models are working", () => processSongs(page));
  for (const { title, file, parts } of [
    { ...MIX, parts: ["Backing track", "Isolated piano"] },
    { ...SOLO, parts: ["Original"] },
  ]) {
    await openSongs(page);
    const [first] = readMidi((await save(page, title, "MIDI")).content).notes;
    await song(page, title).getByRole("link", { name: "Open" }).click();
    await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
    for (const part of parts) {
      await setVolume(page, part, 1);
    }
    // Soft enough that both together never get too loud, so nothing has to be turned down.
    await setVolume(page, "MIDI piano", 0.35);
    await look(page);
    const clicked = Date.now();
    await button(page, "Play").click();
    await expect(button(page, "Pause")).toBeVisible();
    await expect(button(page, "Play")).toBeVisible({ timeout: 15_000 });
    const heard = (await sound.heard()).unbroken(clicked);

    // Whatever parts it was split into, together they are the recording that was uploaded.
    const [original = new Float32Array()] = await openFiles(page, [readFileSync(file)], heard.rate);
    const whole = { heard, from: 0.1, to: 7.5 };
    const { at: began, likeness } = beginningOf(original, { ...whole, about: clicked + 200 });
    expect(likeness).toBeGreaterThan(0.9);
    for (const from of [0.1, 1, 2, 3, 4, 5, 6]) {
      // The MIDI piano plays the same notes, so it can make the recording look a little louder.
      const [volume] = volumesOf([original], { heard, began, from, to: from + 1 }).volumes;
      expect(Math.abs((volume ?? 0) - 1), `volume from ${from} s on`).toBeLessThan(0.25);
    }
    // What else can be heard is the MIDI piano, from the first note in its file on.
    const midi = heard.without([original], began).low();
    expect(midi.level(began + 200, began + 7500)).toBeGreaterThan(-50);
    const due = began + (first?.start ?? 0) * 1000;
    const late = midi.onset(due - 90, due + 150) - due;
    console.log(`${title}: the first note of the MIDI piano is ${late.toFixed(1)} ms late`);
    expect(Math.abs(late)).toBeLessThan(20);
  }
});
