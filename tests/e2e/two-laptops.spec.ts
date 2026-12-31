import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { type Armonic, expect, MOVABLE_CLOCK, test } from "./armonic";
import { caption, look } from "./film";
import { standInLaptop } from "./laptop";
import { addSong, openSongs, prelude, save, silence, song } from "./songs-page";

const recording = readFileSync(prelude("flac"));
const separated = { "backing.flac": recording, "piano.flac": recording };
const transcribed = { "piano.mid": readFileSync("tests/songs/prelude.mid") };
const transcribedSolo = { "piano.flac": recording, ...transcribed };
const [ISOLATING, WRITING] = ["Isolating the piano", "Writing down the notes"];
const [FAST, SLOW] = ["Fast laptop", "Slow laptop"];

type Laptop = ReturnType<typeof standInLaptop>;

// Half a minute can pass at once on the server.
test.use({ runFirst: MOVABLE_CLOCK });

/** Only the fast one has a graphics card. Both have been in touch, and nothing is waiting yet. */
async function twoLaptops({ url }: Armonic) {
  const fast = standInLaptop(url, { name: FAST, hasCard: true });
  const slow = standInLaptop(url, { name: SLOW });
  for (const laptop of [fast, slow]) {
    expect((await laptop.send("/work", { json: { protocol: 2 } })).status).toBe(204);
  }
  return { fast, slow };
}

const add = (page: Page, title: string, kind = "Solo piano") =>
  addSong(page, silence(`${title}.wav`, 2), kind);
const says = (page: Page, title: string, words: string) =>
  expect(song(page, title)).toContainText(words);
const notice = (page: Page) => page.getByRole("complementary", { name: "Laptop" });

/** The laptop has been asking for work all the time. After this, it has done so some more times. */
async function asksAgain(laptop: Laptop) {
  const { asked } = laptop;
  await expect.poll(() => laptop.asked).toBeGreaterThan(asked + 3);
}

test("When both laptops are ready, the one with the graphics card does the songs, one after the other. The other one rests", async ({
  page,
  armonic,
}) => {
  const { fast, slow } = await twoLaptops(armonic);
  await openSongs(page);
  await caption(page, "Two laptops ask for work. Only the fast one has a graphics card");
  const resting = slow.takeStep();
  await add(page, "Night train", "A mix");
  await says(page, "Night train", "Waiting");
  await add(page, "Evening walk");
  await says(page, "Evening walk", "Waiting");
  // The slow one is the first to ask, but both songs wait for the fast one.
  await asksAgain(slow);
  expect(slow.given).toEqual([]);

  await fast.takeStep();
  await fast.report(0.4, 3 * 60);
  await says(page, "Night train", `${ISOLATING} on ${FAST}`);
  await says(page, "Evening walk", "Waiting");
  await look(page);
  await fast.finishStep(separated);
  // Not even between two steps, or between two songs.
  await asksAgain(slow);
  await fast.takeStep();
  await fast.report(0.5, 20);
  await says(page, "Night train", `${WRITING} on ${FAST}`);
  await says(page, "Evening walk", "Waiting");
  await look(page);
  await fast.finishStep(transcribed);
  await says(page, "Night train", "Done");
  await asksAgain(slow);
  await fast.takeStep();
  await fast.report(0.5, 20);
  await says(page, "Evening walk", `${WRITING} on ${FAST}`);
  await look(page);
  await fast.finishStep(transcribedSolo);
  await says(page, "Evening walk", "Done");
  await look(page);

  expect(fast.given).toEqual(["separate", "transcribe", "transcribe"]);
  expect(slow.given).toEqual([]);
  slow.vanish();
  await resting;
});

test("When the laptop with the graphics card is off, asleep, offline or busy with something else, the other one does the songs", async ({
  page,
  armonic,
}) => {
  const { fast, slow } = await twoLaptops(armonic);
  await openSongs(page);
  await caption(page, "The laptop with the graphics card is asleep");
  await armonic.moveClock(31);
  await add(page, "Night train");
  await slow.takeStep();
  await slow.report(0.3, 2 * 60);
  await says(page, "Night train", `${WRITING} on ${SLOW}`);
  await look(page);
  await slow.finishStep(transcribedSolo);
  await says(page, "Night train", "Done");

  await caption(page, "Now it's awake, but another program needs its graphics card");
  fast.isBusy = true;
  const waitingForCard = fast.takeStep();
  await asksAgain(fast);
  await add(page, "Evening walk");
  await slow.takeStep();
  await slow.report(0.3, 2 * 60);
  await says(page, "Evening walk", `${WRITING} on ${SLOW}`);
  await look(page);
  await slow.finishStep(transcribedSolo);
  await says(page, "Evening walk", "Done");
  expect(fast.given).toEqual([]);

  await caption(page, "The graphics card is free again");
  fast.isBusy = false;
  await asksAgain(fast);
  const resting = slow.takeStep();
  await add(page, "Rainy day");
  await waitingForCard;
  await fast.report(0.5, 20);
  await says(page, "Rainy day", `${WRITING} on ${FAST}`);
  await look(page);
  await asksAgain(slow);
  expect(slow.given).toEqual(["transcribe", "transcribe"]);
  slow.vanish();
  await resting;
});

test("If a laptop drops out in the middle of a song, the other one takes over after half a minute. Only the step that it was working on starts over", async ({
  page,
  armonic,
}) => {
  const { fast, slow } = await twoLaptops(armonic);
  const takingOver = slow.takeStep();
  await openSongs(page);
  await add(page, "Night train", "A mix");
  await fast.takeStep();
  await fast.report(0.4, 3 * 60);
  await says(page, "Night train", `${ISOLATING} on ${FAST}`);
  await look(page);
  await fast.finishStep(separated);
  await fast.takeStep();
  await fast.report(0.5, 25);
  await says(page, "Night train", `${WRITING} on ${FAST}`);
  await caption(page, "The fast laptop loses its connection");
  await fast.report(0.6, 20);
  fast.vanish();
  // It could be back soon, so the slow one doesn't jump in at once.
  await armonic.moveClock(20);
  await asksAgain(slow);
  expect(slow.given).toEqual([]);

  await caption(page, "Half a minute has passed");
  await armonic.moveClock(31);
  await expect.poll(() => slow.given).toEqual(["transcribe"]);
  await takingOver;
  await slow.report(0.1, 2 * 60);
  await says(page, "Night train", `${WRITING} on ${SLOW}`);
  await says(page, "Night train", "about 2 minutes left");
  await look(page);
  await slow.finishStep(transcribed);
  await says(page, "Night train", "Done");
  await look(page);
  expect([fast.given, slow.given]).toEqual([["separate", "transcribe"], ["transcribe"]]);
});

test("If a laptop comes back after the other one has taken over its song, only one of them goes on: the one that will be done first. Their files never get mixed up", async ({
  page,
  armonic,
}) => {
  const tone = (key: number) => readFileSync(`tests/songs/tone-${key}.flac`);
  /** What each laptop hands in is a little different, so that everyone can tell whose files these are. */
  const from = {
    fast: { backing: { "backing.flac": tone(57) }, piano: { "piano.flac": tone(69) } },
    slow: { backing: { "backing.flac": tone(81) }, piano: { "piano.flac": recording } },
  };
  /** Both laptops have the song now, and each of them has already handed in its piano. */
  async function takeOver(title: string, { fast, slow }: { fast: Laptop; slow: Laptop }) {
    await add(page, title, "A mix");
    await fast.takeStep();
    await fast.report(0.5, 100);
    await says(page, title, `${ISOLATING} on ${FAST}`);
    await fast.handIn(from.fast.piano);
    await caption(page, "The fast laptop falls asleep, and the slow one takes over");
    fast.vanish();
    away += 31;
    await armonic.moveClock(away);
    await slow.takeStep();
    await slow.report(0.01, 30 * 60);
    await slow.handIn(from.slow.piano);
    await says(page, title, `${ISOLATING} on ${SLOW}`);
    await says(page, title, "about 30 minutes left");
    await look(page);
  }
  async function expectFilesFrom(laptop: "fast" | "slow", title: string) {
    await says(page, title, "Done");
    const { backing, piano } = from[laptop];
    const saved = [await save(page, title, "Backing track"), await save(page, title, "Isolated")];
    const expected = [backing["backing.flac"], piano["piano.flac"]];
    expect(saved.map(({ content }, i) => content.equals(expected[i] ?? recording))).toEqual([
      true,
      true,
    ]);
  }

  let away = 0;
  const laptops = await twoLaptops(armonic);
  const { fast, slow } = laptops;
  await openSongs(page);
  await takeOver("Night train", laptops);
  await caption(page, "The fast laptop wakes up. It only needs a minute and a half more");
  expect((await fast.report(0.6, 90)).status).toBe(204);
  await says(page, "Night train", `${ISOLATING} on ${FAST}`);
  // Now the slow one hears that it can stop, and it rests again.
  expect((await slow.report(0.02, 29 * 60)).status).toBe(410);
  const resting = slow.takeStep();
  await asksAgain(slow);
  await says(page, "Night train", `${ISOLATING} on ${FAST}`);
  await look(page);
  await fast.finishStep(from.fast.backing);
  await fast.takeStep();
  await fast.finishStep(transcribed);
  await expectFilesFrom("fast", "Night train");
  expect(slow.given).toEqual(["separate"]);
  slow.vanish();
  await resting;

  await takeOver("Evening walk", laptops);
  await caption(page, "This time, the slow laptop is nearly done when the fast one wakes up");
  await slow.report(0.95, 40);
  await says(page, "Evening walk", "less than a minute left");
  expect((await fast.report(0.6, 90)).status).toBe(410);
  await says(page, "Evening walk", `${ISOLATING} on ${SLOW}`);
  await look(page);
  expect((await slow.report(0.97, 30)).status).toBe(204);
  await slow.finishStep(from.slow.backing);
  // It has begun this song, so it also finishes it.
  await slow.takeStep();
  await slow.finishStep(transcribed);
  await expectFilesFrom("slow", "Evening walk");
  await look(page);
});

test("As long as one laptop can work, the app doesn't bother me with the other one. If none can, it says why, for each of them", async ({
  page,
  armonic,
}) => {
  const { fast, slow } = await twoLaptops(armonic);
  await openSongs(page);
  await add(page, "Night train");
  await caption(page, "The fast laptop falls asleep, but the slow one can work");
  await armonic.moveClock(31);
  await slow.takeStep();
  await slow.report(0.2, 2 * 60);
  await says(page, "Night train", `${WRITING} on ${SLOW}`);
  await expect(notice(page)).toHaveCount(0);
  await look(page);

  await caption(page, "The slow one falls asleep too");
  slow.vanish();
  await armonic.moveClock(62);
  await expect(notice(page)).toContainText(`${FAST} is asleep, off or offline`);
  await expect(notice(page)).toContainText(`${SLOW} is asleep, off or offline`);
  await says(page, "Night train", "Waiting");
  await look(page);

  await caption(page, "Both are back, but neither of them can work");
  fast.isBusy = true;
  const waitingForCard = fast.takeStep();
  await expect(notice(page)).toContainText(`${FAST} is busy: another program needs`);
  await slow.send("/work", { json: { protocol: 1 } });
  await expect(notice(page)).toContainText(`${SLOW} has an older version`);
  await expect(notice(page)).not.toContainText("asleep");
  await says(page, "Night train", "Waiting");
  await look(page);

  await caption(page, "The graphics card is free again");
  fast.isBusy = false;
  await waitingForCard;
  await fast.report(0.5, 20);
  await says(page, "Night train", `${WRITING} on ${FAST}`);
  await expect(notice(page)).toHaveCount(0);
  await look(page);
});
