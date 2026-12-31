import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { compare, inWords, shortcomings } from "./accuracy";
import { test as base, docker, expect } from "./armonic";
import { fastForward, look } from "./film";
import { writeFlac } from "./flac";
import { openFiles } from "./ingredients";
import { readMidi } from "./midi";
import { showNotes, showSum } from "./proof";
import { addSong, openSongs, rename, save, song } from "./songs-page";
import { sumOf } from "./sum";
import { FOR_CARDS, startWorker } from "./worker";

// The real worker on a real graphics card. GitHub's machines have none, so these tests only run on
// a laptop that has one, with a command of their own: `pnpm test:card`. Nothing else may use the
// card meanwhile.

const MIX = "tests/songs/known-mix.flac";
const RATE = 44_100;

type Start = (options: { hasCard: boolean }) => Promise<void>;
const test = base.extend<{ start: Start }>({
  /** Starts the worker, instead of the one from before. */
  start: async ({ armonic }, use, testInfo) => {
    let worker: Awaited<ReturnType<typeof startWorker>> | undefined;
    await use(async (options) => {
      await worker?.remove();
      worker = await startWorker(armonic.url, options);
    });
    if (testInfo.status !== testInfo.expectedStatus) {
      console.log(`The worker's log:\n${await worker?.log()}`);
    }
    await worker?.remove();
  },
});

const isDone = (page: Page, title: string, minutes: number) =>
  expect(song(page, title)).toContainText("Done", { timeout: minutes * 60_000 });

/** Adds a mix of this length. It repeats the ten seconds of music that were made for tests. */
async function addMix(page: Page, title: string, seconds: number) {
  const [sound = new Float32Array()] = await openFiles(page, [readFileSync(MIX)], RATE);
  const whole = new Float32Array(seconds * RATE).map((_, i) => sound[i % sound.length] ?? 0);
  const buffer = writeFlac([whole], RATE);
  await addSong(page, { name: `${title}.flac`, mimeType: "audio/flac", buffer }, "A mix");
  await expect(song(page, title)).toBeVisible({ timeout: 20_000 });
}

test("With a graphics card like mine, a GTX 1050 Ti, a 4-minute mix is done in about five minutes instead of 35", async ({
  page,
  start,
}) => {
  await openSongs(page);
  await start({ hasCard: true });
  // Before the very first song, the worker downloads the model. That shouldn't count.
  await addSong(page, MIX);
  await fastForward(page, "A short song goes first", () => isDone(page, "Ten Seconds", 10));
  await addMix(page, "Four minutes", 4 * 60);
  await expect(song(page, "Four minutes")).toContainText("4:00");
  const began = Date.now();
  await fastForward(page, "The graphics card is working", () => isDone(page, "Four minutes", 10));
  const minutes = (Date.now() - began) / 60_000;
  console.log(`A mix of four minutes was done after ${minutes.toFixed(2)} minutes`);
  expect(minutes).toBeLessThan(5.5);
  await look(page);
});

test("The notes are as good as without a graphics card, and the backing track and the isolated piano still add up to exactly the original", async ({
  page,
  start,
}) => {
  const known = readMidi(readFileSync("tests/songs/known.mid"));
  const original = readFileSync(MIX);
  async function process(title: string, hasCard: boolean) {
    await openSongs(page);
    await start({ hasCard });
    await addSong(page, MIX);
    await rename(page, "Ten Seconds (mix)", title);
    await fastForward(page, `The real models are working. This time: ${title.toLowerCase()}`, () =>
      isDone(page, title, 5),
    );
    const found = readMidi((await save(page, title, "MIDI")).content);
    const accuracy = compare(known, found);
    console.log(`${title}: ${inWords(accuracy)}`);
    expect(shortcomings(accuracy)).toEqual([]);
    return { title, recording: original, known, found, accuracy };
  }
  const withCard = await process("With a graphics card", true);
  const without = await process("Without a graphics card", false);
  const difference = compare(without.found, withCard.found);
  console.log(`Compared with each other: ${inWords(difference)}`);
  expect([...difference.missed, ...difference.invented]).toEqual([]);

  const backing = (await save(page, withCard.title, "Backing track")).content;
  const piano = (await save(page, withCard.title, "Isolated piano")).content;
  const sum = await sumOf(page, { original, backing, piano });
  expect(sum.moments).toBe(10 * RATE);
  expect(sum.largestDifference).toBe(0);
  await showSum(page, { original, backing, piano }, sum);
  await showNotes(page, [withCard, without]);
});

/**
 * Another program. First, it loads something large into the memory of the card, like most of them
 * do. Two seconds later, it takes three quarters of all that memory, and fails if it doesn't get
 * them. Then it calculates for ten seconds, and says how much it got done.
 */
const OTHER_PROGRAM = `
import time
import torch

def take(megabytes):
    return torch.zeros(megabytes * 2**18, device="cuda")

def calculate(seconds):
    table = torch.randn(3000, 3000, device="cuda")
    end, rounds = time.monotonic() + seconds, 0
    while time.monotonic() < end:
        table = torch.nn.functional.normalize(table @ table)
        torch.cuda.synchronize()
        rounds += 1
    return rounds

first = take(700)
calculate(2)
total = torch.cuda.get_device_properties(0).total_memory // 2**20
rest = take(total * 3 // 4 - 700)
print(calculate(10))
`;

/** Returns how much the other program got done. */
const runOtherProgram = async () =>
  Number(
    await docker(
      ...["run", "--rm", "--gpus", "all", "--network", "none"],
      ...[FOR_CARDS, "python", "-c", OTHER_PROGRAM],
    ),
  );

test("On a real graphics card, another program gets the memory that it needs while Armonic is working, and is as fast as without Armonic. Once it has ended, Armonic uses the card again", async ({
  page,
  start,
}) => {
  await openSongs(page);
  let alone = Number.NaN;
  await fastForward(page, "First, the other program runs alone", async () => {
    alone = await runOtherProgram();
  });
  await start({ hasCard: true });
  await addMix(page, "A minute and a half", 90);
  // First, it says two minutes. So by now, it's really calculating.
  await expect(song(page, "A minute and a half")).toContainText("about 1 minute left", {
    timeout: 90_000,
  });
  await look(page);

  const notice = page.getByRole("complementary", { name: "Laptop" });
  let next = Number.NaN;
  await fastForward(page, "Another program begins to use the graphics card", async () => {
    const running = runOtherProgram();
    await expect(notice).toContainText("another program needs its graphics card", {
      timeout: 30_000,
    });
    next = await running;
  });
  console.log(`Next to Armonic, the other program did ${next} rounds, and ${alone} without it`);
  // If Armonic had stayed, it would have been about half.
  expect(next).toBeGreaterThan(0.8 * alone);
  await fastForward(page, "It has ended, and Armonic uses the card again", async () => {
    await expect(notice).toHaveCount(0, { timeout: 60_000 });
    await isDone(page, "A minute and a half", 5);
  });
  await look(page);
});
