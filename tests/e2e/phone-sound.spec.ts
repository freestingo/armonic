import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { KEYS } from "../../src/piano/keys";
import { expect, test } from "./armonic";
import { caption, cut, look } from "./film";
import { musicBox, numbers, packFrames, writeFlac } from "./flac";
import { beginningOf } from "./ingredients";
import { imitateIPhone } from "./iphone";
import { memoryOfSound } from "./memory";
import { readMidi, tune } from "./midi";
import { boxOf, manifestOf, SIDEWAYS } from "./phone-page";
import { key } from "./piano-page";
import { songs } from "./songs-page";
import { button, jumpTo, openSong, place, songPast, speed, strip } from "./study-page";

test.use({ viewport: SIDEWAYS, isMobile: true, hasTouch: true });

const KNOWN = { ...readMidi(readFileSync("tests/songs/known.mid")), seconds: 10 };
const recorded = (name: string) => readFileSync(`tests/songs/known-${name}.flac`);
const MIX = { ...KNOWN, recording: { backing: recorded("backing"), piano: recorded("piano") } };

/** Below this, in decibels, nobody hears anything. */
const SILENCE = -65;
const RATE = 44_100;

/** A song in which every second sounds different, so that a test can hear where it is. */
function scales(seconds: number) {
  const names = "C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5".split(" ");
  const starts = Array.from({ length: seconds - 2 }, (_, i) => 1 + i);
  const melody = tune(starts.map((_, i) => names[(i * 5) % names.length]).join(" "), starts, 0.5);
  const recording = { original: writeFlac([musicBox(melody, seconds, RATE)], RATE) };
  // A low note of the MIDI piano rings all the time, so that a sudden end would be heard. The laptop
  // has heard the melody too. Here, its notes are too soft to hear them twice.
  const long = Array.from({ length: Math.floor(seconds / 5) }, (_, i) => i * 5 + 0.5);
  const low = tune(long.map(() => "C3").join(" "), long, 4.5, 60);
  const notes = [...low, ...melody.map((note) => ({ ...note, velocity: 1 }))];
  return { notes, seconds, recording, melody };
}

test("I hear a song on an iPhone, even if it's in silent mode", async ({
  page,
  armonic,
  sound,
}) => {
  await imitateIPhone(page, { silentMode: true });
  // First a page that doesn't ask for anything. If it could be heard, the test would mean nothing.
  await page.goto("/settings");
  const tried = Date.now();
  await page.evaluate(async () => {
    const context = new AudioContext();
    const tone = new OscillatorNode(context, { frequency: 440 });
    tone.connect(context.destination);
    tone.start();
    await context.resume();
    await new Promise((over) => setTimeout(over, 500));
    await context.close();
  });
  const muted = await sound.heard();
  expect(muted.level(tried, tried + 500), "a tone in silent mode").toBeLessThan(SILENCE);

  await openSong(page, armonic, "Not so silent", MIX);
  await caption(page, "The phone is in silent mode");
  await button(page, "Play").tap();
  await songPast(page, 5, KNOWN.seconds);
  const now = Date.now();
  await cut(page);
  const heard = await sound.heard();
  expect(heard.level(now - 3000, now), "the song").toBeGreaterThan(-40);
});

test("While a song plays, the screen stays on", async ({ page, armonic }) => {
  const phone = await imitateIPhone(page, { tellsAboutScreen: true });
  const staysOn = (expected: boolean, when: string) =>
    expect.poll(phone.keepsScreenOn, { message: when, intervals: [50] }).toBe(expected);
  await openSong(page, armonic, "Hands on the piano", MIX);
  await staysOn(false, "before the song plays");
  await look(page);
  await button(page, "Play").tap();
  await staysOn(true, "while it plays");
  await songPast(page, 3, KNOWN.seconds);
  await staysOn(true, "while it still plays");
  await button(page, "Pause").tap();
  await staysOn(false, "after a pause");
  await look(page);
  await button(page, "Play").tap();
  await staysOn(true, "while it plays again");
  await phone.lock();
  await page.waitForTimeout(500);
  await phone.unlock();
  await staysOn(false, "after the phone was locked, because the song has paused");
  await button(page, "Play").tap();
  await staysOn(true, "while it goes on");
  await expect(button(page, "Play")).toBeVisible({ timeout: 15_000 });
  await staysOn(false, "after the end of the song");
  await button(page, "Play").tap();
  await staysOn(true, "from the beginning");
  await page.getByRole("link", { name: "Songs" }).tap();
  await expect(songs(page)).toHaveCount(1);
  await staysOn(false, "in the list of songs");
});

test("If a call comes in, or if I lock the phone or open another app, the song pauses. Afterwards, one tap goes on from the same place", async ({
  page,
  armonic,
  sound,
}) => {
  test.setTimeout(90_000);
  const seconds = 60;
  const { melody, ...song } = scales(seconds);
  const phone = await imitateIPhone(page);
  await openSong(page, armonic, "Interrupted", song);
  await button(page, "Play").tap();
  const stops: { what: string; from: number; tapped: number; at: number }[] = [];
  for (const [what, begin, end] of [
    ["a call", phone.ring, phone.hangUp],
    ["the locked phone", phone.lock, phone.unlock],
    ["another app", phone.openAnotherApp, phone.comeBack],
  ] as const) {
    await songPast(page, (stops.at(-1)?.at ?? 0) + 2.5, seconds);
    const [before, began] = [await place(page, seconds), Date.now()];
    await begin();
    // The button shows it at once, and not only after a tap.
    await expect(button(page, "Play"), `the button during ${what}`).toBeVisible({ timeout: 1000 });
    const [from, at] = [Date.now(), await place(page, seconds)];
    // It's still where I've just heard it.
    expect(at, `the place during ${what}`).toBeGreaterThan(before - 0.05);
    expect(at, `the place during ${what}`).toBeLessThan(before + (from - began) / 1000 + 0.1);
    await page.waitForTimeout(1500);
    await end();
    // Nothing goes on by itself.
    await page.waitForTimeout(800);
    await look(page);
    expect(await place(page, seconds), `the place after ${what}`).toBeCloseTo(at, 1);
    const tapped = Date.now();
    await button(page, "Play").tap();
    await expect(button(page, "Pause")).toBeVisible();
    stops.push({ what, from, tapped, at });
  }
  await songPast(page, (stops.at(-1)?.at ?? 0) + 2.5, seconds);

  // Whoever taps too early sees why there's nothing to hear, and doesn't have to tap again.
  await phone.ring();
  await expect(button(page, "Play")).toBeVisible({ timeout: 1000 });
  const waitsAt = await place(page, seconds);
  await button(page, "Play").tap();
  await expect(page.getByText("maybe because of a call")).toBeVisible();
  await look(page);
  expect(await place(page, seconds)).toBeCloseTo(waitsAt, 1);
  await phone.hangUp();
  await expect(page.getByText("maybe because of a call")).toHaveCount(0);
  await songPast(page, waitsAt + 1, seconds);
  await cut(page);
  const heard = await sound.heard();
  const recording = musicBox(melody, seconds, heard.rate);
  for (const { what, from, tapped, at } of stops) {
    // The last note may still fade out for a moment.
    expect(heard.level(from + 700, tapped), `during ${what}`).toBeLessThan(SILENCE);
    // What's heard after the tap is the song from the same place on.
    const part = { from: at + 0.3, to: at + 2.3, within: 1500 };
    const { at: began, likeness } = beginningOf(recording, {
      ...{ heard, ...part },
      about: tapped + 300 - at * 1000,
    });
    expect(likeness, `the song after ${what}`).toBeGreaterThan(0.3);
    const goesOn = began + at * 1000;
    expect(goesOn - tapped, `ms until it goes on after ${what}`).toBeLessThan(1000);
    // And not a remainder of what was cut off before that.
    const remainder = heard.level(tapped, Math.max(tapped + 1, goesOn - 40));
    expect(remainder, `right before it goes on after ${what}`).toBeLessThan(SILENCE);
  }
});

/** Where the passage is, in seconds. */
async function passageOf(page: Page, seconds: number) {
  const [whole, part] = [
    await strip(page).boundingBox(),
    await strip(page).getByTestId("passage").boundingBox(),
  ];
  if (!whole || !part) {
    throw new Error("There's no passage on the strip");
  }
  const at = (x: number) => ((x - whole.x) / whole.width) * seconds;
  return { from: at(part.x), to: at(part.x + part.width) };
}

test("If the phone has closed Armonic in the meantime, the song opens at the same place again, with the same speed and passage", async ({
  page,
  armonic,
  sound,
}) => {
  test.setTimeout(90_000);
  const seconds = 60;
  const phone = await imitateIPhone(page);
  await openSong(page, armonic, "Where was I", scales(seconds));
  const isFresh = async () => {
    await expect(button(page, "Speed")).toContainText("100%");
    await expect(strip(page).getByTestId("passage")).toHaveCount(0);
    expect(await place(page, seconds)).toBeCloseTo(0, 1);
  };
  await isFresh();
  await jumpTo(page, 20 / seconds);
  await button(page, "Play").tap();
  await songPast(page, 21, seconds);
  await button(page, "Passage begins here").tap();
  await songPast(page, 25, seconds);
  await button(page, "Passage ends here").tap();
  await button(page, "Speed").tap();
  await speed(page).fill("50");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await songPast(page, 22.5, seconds);
  await phone.lock();
  await expect(button(page, "Play")).toBeVisible();
  let at = await place(page, seconds);
  const passage = await passageOf(page, seconds);
  expect(passage.to - passage.from).toBeGreaterThan(3);

  const isAsBefore = async () => {
    await expect(page.getByRole("heading", { name: "Where was I" })).toBeVisible();
    await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
    expect(await place(page, seconds), "the place").toBeCloseTo(at, 1);
    await expect(button(page, "Speed")).toContainText("50%");
    await expect(strip(page).getByTestId("passage")).toBeVisible();
    const now = await passageOf(page, seconds);
    expect(now.from, "the beginning of the passage").toBeCloseTo(passage.from, 1);
    expect(now.to, "its end").toBeCloseTo(passage.to, 1);
    await expect(button(page, "Repeat the passage")).toHaveAttribute("aria-pressed", "true");
  };
  await phone.closeAndLoadAgain();
  await caption(page, "The phone has closed Armonic in the meantime, so the page loads again");
  await isAsBefore();
  await look(page);
  // One tap goes on from there, half as fast.
  await button(page, "Play").tap();
  await songPast(page, at + 0.2, seconds);
  const [begin, first] = [Date.now(), await place(page, seconds)];
  await page.waitForTimeout(2000);
  const [end, last] = [Date.now(), await place(page, seconds)];
  expect((last - first) / ((end - begin) / 1000), "the speed").toBeCloseTo(0.5, 1);
  expect((await sound.heard()).level(begin, end), "the song").toBeGreaterThan(-50);
  await button(page, "Pause").tap();

  // It's the same if Armonic is on the home screen, and I open it with its icon.
  const { start_url } = await manifestOf(page);
  at = await place(page, seconds);
  await page.goto(start_url);
  await isAsBefore();
  await caption(page, "The same from the home screen");
  // Whoever goes back to the list has left the song. The next time, it begins at the beginning.
  await page.getByRole("link", { name: "Songs" }).tap();
  await expect(songs(page)).toHaveCount(1);
  await page.goto(start_url);
  await expect(songs(page)).toHaveCount(1);
  const openFromList = async () => {
    await songs(page).first().getByRole("link", { name: "Open" }).tap();
    await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
  };
  await openFromList();
  await isFresh();
  // That also counts if I've closed the page myself, and start with the list again.
  await jumpTo(page, 0.5);
  expect(await place(page, seconds)).toBeCloseTo(seconds / 2, 0);
  await page.goto("/");
  await openFromList();
  await isFresh();
});

test("On a phone, all the sound of a song together never needs more than 250 MB of memory, however long the song is", async ({
  page,
  armonic,
  browser,
  sound,
}) => {
  test.setTimeout(120_000);
  // As long as songs can be, and with as many samples per second as usual. Silence takes up as much
  // memory as music once it's opened, but makes a small file.
  const [seconds, rate] = [1800, 48_000];
  const side = numbers(new Float32Array(4096));
  const long = packFrames(
    Array.from({ length: Math.floor((seconds * rate) / 4096) }, () => [side, side]),
    rate,
  );
  // The notes need every recording of the piano, from the softest touch to the hardest.
  const all = Array.from({ length: 88 * 4 }, (_, i) => ({
    key: 21 + (i % 88),
    velocity: [30, 60, 85, 115][Math.floor(i / 88)] ?? 0,
    start: 1 + i * 5,
    end: 1.5 + i * 5,
  }));
  await openSong(page, armonic, "Half an hour", {
    ...{ notes: all, seconds, recording: { backing: long, piano: long } },
  });
  const measured: number[] = [];
  const measure = async (when: string) => {
    const megabytes = Math.round((await memoryOfSound(browser)) / 1e6);
    test.info().annotations.push({ type: "memory", description: `${when}: ${megabytes} MB` });
    await caption(page, `${when}, all sound together takes ${megabytes} MB`);
    measured.push(megabytes);
  };
  /** Jumps to a place, and waits until everything is there that belongs to it. */
  const jumpFarTo = async (place: number) => {
    const last = Math.floor(((place + 28) * rate) / (32 * 4096));
    const isThere = page.waitForResponse((answer) => answer.url().endsWith(`/piano/${last}`));
    await jumpTo(page, place / seconds);
    await isThere;
    await page.waitForTimeout(500);
  };
  await measure("At the beginning");
  await button(page, "Play").tap();
  await songPast(page, 3, seconds);
  // The most sound has to be ready when a passage has begun far away from where the song is now.
  await button(page, "Passage begins here").tap();
  await jumpFarTo(900);
  await measure("With a passage that began a quarter of an hour ago");
  await jumpFarTo(1620);
  await measure("After another jump");
  expect(Math.max(...measured), "MB for all sound").toBeLessThan(250);
  // The measurement has to notice the piano, or it would mean nothing.
  expect(Math.min(...measured), "MB for all sound").toBeGreaterThan(100);

  // Nothing of the piano is missing because of that, and it's still in tune.
  await button(page, "Pause").tap();
  await page.waitForTimeout(500);
  for (const name of ["C1", "C3", "C5", "C7"]) {
    const pressed = Date.now();
    await page.touchscreen.tap(...(await frontOf(page, name)));
    await page.waitForTimeout(700);
    const heard = await sound.heard();
    const onset = heard.onset(pressed - 100, pressed + 500);
    const midi = KEYS.find((one) => one.name === name)?.midi ?? 0;
    expect(
      Math.abs(heard.centsFrom(midi, onset + 40, onset + 240)),
      `${name} in tune`,
    ).toBeLessThan(40);
  }
});

/** Where a finger strikes a key hard. */
async function frontOf(page: Page, name: string): Promise<[x: number, y: number]> {
  const { x, y, width, height } = await boxOf(key(page, name));
  return [x + width / 2, y + height * 0.9];
}
