import { readFileSync } from "node:fs";
import { DRIVE, expect, test } from "./armonic";
import { caption, look } from "./film";
import { standInLaptop } from "./laptop";
import { openPiano } from "./piano-page";
import { addSong, openSongs, prelude, silence, song } from "./songs-page";

/** What the real worker would hand in. The stand-in always returns the same short files. */
const separated = {
  "backing.flac": readFileSync("tests/songs/prelude.flac"),
  "piano.flac": readFileSync("tests/songs/prelude.flac"),
};
const transcribed = { "piano.mid": readFileSync("tests/songs/prelude.mid") };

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
  await laptop.finishStep(transcribed);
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
    await laptop.finishStep(transcribed);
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
      stranger.send("/work", { json: { protocol: 1 } }),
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

/** The server's clock runs ahead by as many milliseconds as the file /ahead says. */
const MOVABLE_CLOCK = `
  import { existsSync, readFileSync } from "node:fs";
  const RealDate = Date;
  const ahead = () => (existsSync("/ahead") ? Number(readFileSync("/ahead", "utf8")) : 0);
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + ahead()])); }
    static now() { return RealDate.now() + ahead(); }
  };`;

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
    await armonic.run("echo 31000 > /ahead");
    await expect(notice).toContainText("Waiting for the laptop");
    await expect(song(page, "Prelude (OGG)")).toContainText("Waiting");
    await look(page);

    await caption(page, "The laptop wakes up");
    await laptop.report(0.5);
    await expect(notice).toHaveCount(0);
    await expect(song(page, "Prelude (OGG)")).toContainText("Writing down the notes");
    await laptop.finishStep(transcribed);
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
    [0, "The laptop has an older version"],
    [2, "The laptop already has a newer version"],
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
  await laptop.finishStep(transcribed);

  const save = async (title: string, what: string) => {
    await song(page, title).getByRole("button", { name: "Download" }).click();
    const file = page.getByRole("menuitem", { name: what });
    await expect(file).toBeVisible();
    await look(page);
    const saving = page.waitForEvent("download");
    await file.click();
    const download = await saving;
    // While this menu fades out, there would be two if the next one opened already.
    await expect(page.getByRole("menu")).toHaveCount(0);
    return { name: download.suggestedFilename(), content: readFileSync(await download.path()) };
  };
  await expect(song(page, "Prelude (MP3)")).toContainText("Done");
  expect(await save("Prelude (MP3)", "Backing track")).toEqual({
    name: "Prelude (MP3) (backing track).flac",
    content: separated["backing.flac"],
  });
  expect(await save("Prelude (MP3)", "Isolated piano")).toEqual({
    name: "Prelude (MP3) (piano).flac",
    content: separated["piano.flac"],
  });
  const midi = { content: transcribed["piano.mid"] };
  expect(await save("Prelude (MP3)", "MIDI")).toEqual({
    name: "Prelude (MP3) (piano).mid",
    ...midi,
  });
  await caption(page, "Saved: Prelude (MP3) (backing track).flac, (piano).flac and (piano).mid");
  await expect(song(page, "Prelude (OGG)")).toContainText("Done");
  expect(await save("Prelude (OGG)", "MIDI")).toEqual({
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
  const player = song(page, "Three tones").locator("audio");
  await player.evaluate((audio: HTMLAudioElement) => audio.play());
  for (const [name, key] of [
    ["Original", 57],
    ["Backing track", 69],
    ["Piano", 81],
  ] as const) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(1200);
    const now = Date.now();
    const heard = await sound.heard();
    expect(heard.level(now - 500, now - 100), name).toBeGreaterThan(-40);
    expect(Math.abs(heard.centsFrom(key, now - 500, now - 100)), name).toBeLessThan(40);
  }
  // Changing the recording goes on at the same moment of the song.
  expect(await player.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(2);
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
  const player = song(page, "One tone").locator("audio");
  await player.press("Space");
  const played = () => player.evaluate((audio: HTMLAudioElement) => audio.currentTime);
  await expect.poll(played).toBeGreaterThan(1);
  const now = Date.now();
  const heard = await sound.heard();
  expect(heard.level(now - 500, now - 100)).toBeGreaterThan(-40);
  expect(Math.abs(heard.centsFrom(57, now - 500, now - 100))).toBeLessThan(40);
});
