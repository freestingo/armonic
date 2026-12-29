import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { DRIVE, expect, MOVABLE_CLOCK, test } from "./armonic";
import { caption, look } from "./film";
import { musicBox, writeFlac } from "./flac";
import { standInLaptop } from "./laptop";
import { tune } from "./midi";
import { openPiano } from "./piano-page";
import { addSong, openSongs, prelude, save, silence, song } from "./songs-page";
import { button, drag } from "./study-page";

/** What the real worker would hand in. The stand-in always returns the same short files. */
const separated = {
  "backing.flac": readFileSync("tests/songs/prelude.flac"),
  "piano.flac": readFileSync("tests/songs/prelude.flac"),
};
const transcribed = { "piano.mid": readFileSync("tests/songs/prelude.mid") };
/** Solo piano doesn't get isolated, so its recording comes with the notes. */
const transcribedSolo = { "piano.flac": separated["piano.flac"], ...transcribed };

test("For each song, I see what's happening: waiting, isolating the piano, writing down the notes, done or failed. The list changes by itself", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await addSong(page, prelude("mp3"), "A mix");
  await expect(song(page, "Prelude (MP3)")).toContainText("Waiting");
  await addSong(page, prelude("ogg"), "Solo piano");
  await expect(song(page, "Prelude (OGG)")).toContainText("Waiting");
  await look(page);

  await laptop.takeStep();
  await laptop.report(0.1);
  await expect(song(page, "Prelude (MP3)")).toContainText("Isolating the piano");
  await expect(song(page, "Prelude (OGG)")).toContainText("Waiting");
  await look(page);
  await laptop.finishStep(separated);
  await laptop.takeStep();
  await laptop.report(0.1);
  await expect(song(page, "Prelude (MP3)")).toContainText("Writing down the notes");
  await look(page);
  await laptop.finishStep(transcribed);
  await expect(song(page, "Prelude (MP3)")).toContainText("Done");
  await look(page);

  // Solo piano has nothing to isolate.
  await laptop.takeStep();
  await laptop.report(0.1);
  await expect(song(page, "Prelude (OGG)")).toContainText("Writing down the notes");
  await laptop.fail("The recording is damaged");
  await expect(song(page, "Prelude (OGG)")).toContainText("Failed");
  await look(page);
});

test("While a song is being processed, I see roughly how much longer it takes", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await addSong(page, prelude("mp3"));
  await laptop.takeStep();
  for (const [share, seconds, words] of [
    [0.05, 25 * 60, "about 25 minutes left"],
    [0.5, 12 * 60 + 20, "about 12 minutes left"],
    [0.97, 40, "less than a minute left"],
  ] as const) {
    await laptop.report(share, seconds);
    await expect(song(page, "Prelude (MP3)")).toContainText(words);
    await expect(song(page, "Prelude (MP3)").getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      String(share * 100),
    );
    await look(page);
  }
});

test("If the laptop restarts in the middle of a song, only the step it was working on starts over", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await addSong(page, prelude("mp3"));
  await laptop.takeStep();
  await laptop.finishStep(separated);
  await laptop.takeStep();
  await laptop.report(0.6);
  await expect(song(page, "Prelude (MP3)")).toContainText("Writing down the notes");

  await caption(page, "The laptop restarts");
  laptop.vanish();
  const restarted = standInLaptop(armonic.url);
  await restarted.takeStep();
  await restarted.report(0.1);
  await expect(song(page, "Prelude (MP3)")).toContainText("Writing down the notes");
  await restarted.finishStep(transcribed);
  await expect(song(page, "Prelude (MP3)")).toContainText("Done");
  expect([laptop.given, restarted.given]).toEqual([["separate", "transcribe"], ["transcribe"]]);
  await look(page);
});

test("If a song fails, I see the reason in plain words and can try again", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await addSong(page, prelude("ogg"), "Solo piano");
  await laptop.takeStep();
  await laptop.fail("The laptop ran out of memory");
  const failed = song(page, "Prelude (OGG)");
  await expect(failed).toContainText("The laptop ran out of memory");
  await look(page);
  await failed.getByRole("button", { name: "Try again" }).click();
  await expect(failed).toContainText("Waiting");
  await laptop.takeStep();
  await laptop.finishStep(transcribedSolo);
  await expect(failed).toContainText("Done");
  await look(page);
});

test("Several songs are processed one after the other, in the order they were added", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  const titles = ["First", "Second", "Third"];
  for (const title of titles) {
    await addSong(page, silence(`${title}.wav`, 2), "Solo piano");
    await expect(song(page, title)).toContainText("Waiting");
  }
  for (const [index, title] of titles.entries()) {
    await laptop.takeStep();
    await laptop.report(0.5);
    await expect(song(page, title)).toContainText("Writing down the notes");
    for (const later of titles.slice(index + 1)) {
      await expect(song(page, later)).toContainText("Waiting");
    }
    await look(page);
    await laptop.finishStep(transcribedSolo);
    await expect(song(page, title)).toContainText("Done");
  }
});

test("Only my laptop can fetch songs to work on and hand in results. That takes a secret key, which only the laptop and the VPS have", async ({
  page,
  armonic,
}) => {
  await openSongs(page);
  await addSong(page, prelude("mp3"));
  await expect(song(page, "Prelude (MP3)")).toContainText("Waiting");
  const stored = await armonic.run(`cd ${DRIVE}/armonic/stems && ls -d ????????????`);
  await caption(
    page,
    "Strangers without the right key try to fetch the song and to hand in results",
  );
  for (const key of ["", "a wrong key"]) {
    const stranger = standInLaptop(armonic.url, { key });
    const answers = await Promise.all([
      stranger.send("/work", { json: { protocol: 2 } }),
      stranger.send(`/songs/${stored}/original.mp3`, { method: "GET" }),
      stranger.send(`/songs/${stored}/piano.mid`, { method: "PUT", body: new Uint8Array([1]) }),
      stranger.send(`/songs/${stored}/finish`, { json: { stage: "separate" } }),
      stranger.send(`/songs/${stored}/fail`, { json: { reason: "Ha!" } }),
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401, 401]);
  }
  await caption(page, "The server refuses all of it, and the song still waits");
  await page.reload();
  await expect(song(page, "Prelude (MP3)")).toContainText("Waiting");
  expect(await armonic.songsIn("armonic/stems")).toEqual(["song", "song/original.mp3"]);
});

test.describe("while the laptop sleeps", () => {
  test.use({ runFirst: MOVABLE_CLOCK });

  test("If my laptop is asleep, off or offline, the app says that it's waiting for the laptop. When the laptop is back, the work goes on by itself", async ({
    page,
    armonic,
  }) => {
    const laptop = standInLaptop(armonic.url);
    const notice = page.getByRole("complementary", { name: "Laptop" });
    await openSongs(page);
    await addSong(page, prelude("ogg"), "Solo piano");
    await laptop.takeStep();
    await laptop.report(0.4);
    await expect(song(page, "Prelude (OGG)")).toContainText("Writing down the notes");
    await expect(notice).toHaveCount(0);

    await caption(page, "The laptop falls asleep");
    laptop.vanish();
    await armonic.moveClock(31);
    await expect(notice).toContainText("Waiting for the laptop");
    await expect(song(page, "Prelude (OGG)")).toContainText("Waiting");
    await look(page);

    await caption(page, "The laptop wakes up");
    await laptop.report(0.5);
    await expect(notice).toHaveCount(0);
    await expect(song(page, "Prelude (OGG)")).toContainText("Writing down the notes");
    await laptop.finishStep(transcribedSolo);
    await expect(song(page, "Prelude (OGG)")).toContainText("Done");
    await look(page);
  });
});

test("If Armonic on the VPS and on the laptop have versions that don't fit together, songs wait, and the app says why", async ({
  page,
  armonic,
}) => {
  await openSongs(page);
  await addSong(page, prelude("ogg"), "Solo piano");
  const notice = page.getByRole("complementary", { name: "Laptop" });
  for (const [protocol, reason] of [
    [1, "The laptop has an older version"],
    [3, "The laptop already has a newer version"],
  ] as const) {
    const answer = await standInLaptop(armonic.url).send("/work", { json: { protocol } });
    expect(answer.status).toBe(204);
    await expect(notice).toContainText(reason);
    await expect(song(page, "Prelude (OGG)")).toContainText("Waiting");
    await look(page);
  }
  const updated = standInLaptop(armonic.url);
  await updated.takeStep();
  await updated.report(0.5);
  await expect(notice).toHaveCount(0);
  await expect(song(page, "Prelude (OGG)")).toContainText("Writing down the notes");
});

test("When a mix is done, I can download the backing track, the isolated piano and the MIDI file. For solo piano, I can download the MIDI file. The files are named after the song", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await addSong(page, prelude("mp3"), "A mix");
  await laptop.takeStep();
  await laptop.finishStep(separated);
  await laptop.takeStep();
  await laptop.finishStep(transcribed);
  await addSong(page, prelude("ogg"), "Solo piano");
  await laptop.takeStep();
  await laptop.finishStep(transcribedSolo);

  await expect(song(page, "Prelude (MP3)")).toContainText("Done");
  expect(await save(page, "Prelude (MP3)", "Backing track")).toEqual({
    name: "Prelude (MP3) (backing track).flac",
    content: separated["backing.flac"],
  });
  expect(await save(page, "Prelude (MP3)", "Isolated piano")).toEqual({
    name: "Prelude (MP3) (piano).flac",
    content: separated["piano.flac"],
  });
  const midi = { content: transcribed["piano.mid"] };
  expect(await save(page, "Prelude (MP3)", "MIDI")).toEqual({
    name: "Prelude (MP3) (piano).mid",
    ...midi,
  });
  await caption(page, "Saved: Prelude (MP3) (backing track).flac, (piano).flac and (piano).mid");
  await expect(song(page, "Prelude (OGG)")).toContainText("Done");
  expect(await save(page, "Prelude (OGG)", "MIDI")).toEqual({
    name: "Prelude (OGG) (piano).mid",
    ...midi,
  });
  await song(page, "Prelude (OGG)").getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("menuitem", { name: "Isolated piano" })).toHaveCount(0);
  await look(page);
});

test("I can listen to the original, the backing track and the isolated piano right in the app, one at a time, to hear whether the separation worked", async ({
  page,
  armonic,
  sound,
}) => {
  const laptop = standInLaptop(armonic.url);
  const tone = (key: number) => readFileSync(`tests/songs/tone-${key}.flac`);
  await openSongs(page);
  await addSong(page, { name: "Three tones.flac", mimeType: "audio/flac", buffer: tone(57) });
  await laptop.takeStep();
  await laptop.finishStep({ "backing.flac": tone(69), "piano.flac": tone(81) });
  await laptop.takeStep();
  await laptop.finishStep(transcribed);
  await expect(song(page, "Three tones")).toContainText("Done");

  await song(page, "Three tones").getByRole("button", { name: "Listen" }).click();
  await button(page, "Play").click();
  for (const [name, key] of [
    ["Original", 57],
    ["Backing track", 69],
    ["Piano", 81],
  ] as const) {
    await button(page, name).click();
    await expect(button(page, name)).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(1200);
    const now = Date.now();
    const heard = await sound.heard();
    expect(heard.level(now - 500, now - 100), name).toBeGreaterThan(-40);
    expect(Math.abs(heard.centsFrom(key, now - 500, now - 100)), name).toBeLessThan(40);
  }
  // Changing the recording goes on at the same moment of the song.
  expect(Number(await placeInRecording(page).inputValue())).toBeGreaterThan(2);
});

const placeInRecording = (page: Page) =>
  page.getByRole("slider", { name: "Place in the recording" });

test("In the list, I can pause a recording, jump to another place in it and go on from there", async ({
  page,
  sound,
}) => {
  // Ten seconds of low notes, and then ten seconds of high ones.
  const starts = Array.from({ length: 38 }, (_, i) => 0.5 + i / 2);
  const names = starts.map((start) => (start < 10 ? "C4" : "G5")).join(" ");
  const buffer = writeFlac([musicBox(tune(names, starts), 20, 44_100)], 44_100);
  await openSongs(page);
  await addSong(page, { name: "Low and high.flac", mimeType: "audio/flac", buffer });
  const row = song(page, "Low and high");
  await row.getByRole("button", { name: "Listen" }).click();
  await expect(row).toContainText("0:00 / 0:20");
  /** The pitch of what could be heard in the last 400 ms. */
  const isPlaying = async (key: number) => {
    await page.waitForTimeout(1200);
    const [now, heard] = [Date.now(), await sound.heard()];
    expect(heard.level(now - 500, now - 100)).toBeGreaterThan(-40);
    expect(Math.abs(heard.centsFrom(key, now - 500, now - 100))).toBeLessThan(40);
  };
  await button(page, "Play").click();
  await expect(row).toContainText("0:01 / 0:20");
  await isPlaying(60);

  await button(page, "Pause").click();
  await expect(button(page, "Play")).toBeVisible();
  const paused = Date.now();
  const place = await placeInRecording(page).inputValue();
  await page.waitForTimeout(1200);
  expect((await sound.heard()).level(paused + 300, paused + 1100)).toBeLessThan(-65);
  expect(await placeInRecording(page).inputValue()).toBe(place);

  await drag(page, placeInRecording(page), 0.7);
  await expect(row).toContainText("0:14 / 0:20");
  await look(page);
  await button(page, "Play").click();
  await isPlaying(79);
  // At its end, it stops by itself, and begins again after another click.
  await drag(page, placeInRecording(page), 0.97);
  await expect(button(page, "Play")).toBeVisible();
  await button(page, "Play").click();
  await expect(row).toContainText("0:01 / 0:20");
});

test.describe("when a recording can't be loaded", () => {
  test.use({ expectedProblems: [/status of 503/] });

  test("If a recording can't be played, the list says so, and I can try again", async ({
    page,
    armonic,
  }) => {
    await openSongs(page);
    await addSong(page, prelude("mp3"));
    const row = song(page, "Prelude (MP3)");
    await row.getByRole("button", { name: "Listen" }).click();
    await caption(page, "The network drive loses its connection");
    await armonic.run(`mv ${DRIVE} /mnt/gone && install --directory --owner node ${DRIVE}`);
    await button(page, "Play").click();
    await expect(row.getByRole("alert")).toContainText("can't be played at the moment");
    await look(page);
    await armonic.run(`rm -r ${DRIVE} && mv /mnt/gone ${DRIVE}`);
    await caption(page, "It's back");
    await button(page, "Play").click();
    await expect(row).toContainText("0:01 / 0:07");
    await expect(row.getByRole("alert")).toHaveCount(0);
  });
});

test("I can listen without touching the mouse", async ({ page, sound }) => {
  await openPiano(page);
  const buffer = readFileSync("tests/songs/tone-57.flac");
  await addSong(page, { name: "One tone.flac", mimeType: "audio/flac", buffer });
  await expect(song(page, "One tone")).toBeVisible();
  // As if nobody had touched the page so far.
  await sound.fallAsleep();
  await caption(page, "From here on, only with the keyboard");
  await page.getByRole("button", { name: "Listen" }).press("Enter");
  await button(page, "Play").press("Space");
  await expect(song(page, "One tone")).toContainText("0:01 / 0:06");
  await page.waitForTimeout(500);
  const now = Date.now();
  const heard = await sound.heard();
  expect(heard.level(now - 500, now - 100)).toBeGreaterThan(-40);
  expect(Math.abs(heard.centsFrom(57, now - 500, now - 100))).toBeLessThan(40);
});
