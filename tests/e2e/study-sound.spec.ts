import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { DRIVE, expect, test } from "./armonic";
import { testWithConnection } from "./connection";
import { caption, look } from "./film";
import { metronome, musicBox, numbers, packFrames, writeFlac } from "./flac";
import { beginningOf, openFiles, volumesOf } from "./ingredients";
import { readMidi, tune } from "./midi";
import { song } from "./songs-page";
import type { Heard } from "./sound";
import {
  addFinishedSong,
  button,
  jumpTo,
  openSong,
  place,
  Seen,
  setSpeed,
  setVolume,
  slider,
  sliders,
  songPast,
  soundName,
  speed,
  time,
  volumeOf,
  watch,
} from "./study-page";
import { letTabsHide } from "./tabs";

/** Ten seconds of music whose parts are known: a band, and a piano that plays these notes. */
const BAND = readFileSync("tests/songs/known-backing.flac");
const PIANO = readFileSync("tests/songs/known-piano.flac");
const KNOWN = { ...readMidi(readFileSync("tests/songs/known.mid")), seconds: 10 };
const MIX = { ...KNOWN, recording: { backing: BAND, piano: PIANO } };
const SOLO = { ...KNOWN, recording: { original: PIANO } };
const IN_MIX = ["Backing track", "Isolated piano", "MIDI piano"];

/** Below this, in decibels, nobody hears anything. */
const SILENCE = -65;
const about = (value: number, digits = 1) => expect.closeTo(value, digits);

type Listener = { heard(): Promise<Heard> };

/** Plays the song from here to its end, and says when that began. */
async function playToTheEnd(page: Page) {
  const clicked = Date.now();
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  await expect(button(page, "Play")).toBeVisible({ timeout: 15_000 });
  return clicked;
}

/** Plays the song from its beginning up to this place, and says when that began. */
async function playUntil(page: Page, place: number) {
  const clicked = Date.now();
  await button(page, "Play").click();
  await songPast(page, place, 10);
  await button(page, "Stop").click();
  return clicked;
}

/**
 * Listens to the MIDI piano while nothing else can be heard, to know its sound. It's the same every
 * time that a song is played from its beginning. The result finds it again, together with others.
 */
async function learnMidi(page: Page, sound: Listener, until: number) {
  const clicked = await playUntil(page, until);
  const learned = (await sound.heard()).unbroken(clicked).mono(clicked, clicked + until * 1000);
  return (search: { heard: Heard; began: number; from: number; to: number }) => {
    const { heard, began } = search;
    const { at } = beginningOf(learned, { ...search, about: began - 100 });
    return learned.subarray(Math.round(((began - at) / 1000) * heard.rate));
  };
}

test("I can set the volume of the backing track, the isolated piano and the MIDI piano separately while a song plays. For solo piano, there are two sliders instead: original and MIDI piano", async ({
  page,
  armonic,
  sound,
}) => {
  await openSong(page, armonic, "Ten seconds with a band", MIX);
  await expect(sliders(page)).toHaveCount(3);
  // Together, they're never too loud in this test. So nothing has to be turned down.
  await setVolume(page, "Backing track", 1);
  await setVolume(page, "Isolated piano", 0);
  await setVolume(page, "MIDI piano", 0.6);
  expect(await Promise.all(IN_MIX.map((name) => volumeOf(page, name)))).toEqual([100, 0, 60]);
  await caption(page, "First without the isolated piano, to get to know the MIDI piano");
  const clickedFirst = await playToTheEnd(page);
  const without = (await sound.heard()).unbroken(clickedFirst);
  const [band, isolated] = await openFiles(page, [BAND, PIANO], without.rate);
  if (!band || !isolated) {
    throw new Error("The files can't be opened");
  }
  // At the top, the band sounds exactly like its file. Without it, only the MIDI piano is left.
  const early = { from: 0.1, to: 1.4 };
  const firstBegan = beginningOf(band, { heard: without, ...early, about: clickedFirst + 200 }).at;
  const midi = without
    .without([band], firstBegan)
    .mono(firstBegan, firstBegan + MIX.seconds * 1000);

  await setVolume(page, "Backing track", 0.6);
  await setVolume(page, "Isolated piano", 0.6);
  await caption(page, "Now all three. One after the other gets softer");
  const clicked = Date.now();
  await button(page, "Play").click();
  await songPast(page, 1.5, 10);
  const moves: { from: number; to: number }[] = [];
  for (const name of IN_MIX) {
    const from = Date.now();
    await setVolume(page, name, 0.3);
    moves.push({ from, to: Date.now() });
    await page.waitForTimeout(1500);
  }
  const over = Date.now();
  const heard = (await sound.heard()).unbroken(clicked);
  const began = beginningOf(band, { heard, ...early, about: clicked + 200 }).at;
  const all = [band, isolated, midi];
  const between = (from = began, to = over) => {
    const part = { from: (from - began) / 1000 + 0.15, to: (to - began) / 1000 - 0.15 };
    return volumesOf(all, { heard, began, ...part }).volumes;
  };
  const [first, second, third] = moves;
  let before = between(began, first?.from);
  for (const [i, after] of [
    between(first?.to, second?.from),
    between(second?.to, third?.from),
    between(third?.to, over),
  ].entries()) {
    for (const [k, name] of IN_MIX.entries()) {
      const change = (after[k] ?? 0) / (before[k] ?? 0);
      if (k === i) {
        expect(change, `${name} gets softer`).toBeLessThan(0.5);
        expect(change, `${name} can still be heard`).toBeGreaterThan(0.1);
      } else {
        expect(change, `${name} stays the same`).toBeCloseTo(1, 1);
      }
    }
    before = after;
  }

  await openSong(page, armonic, "Ten seconds of solo piano", SOLO);
  await expect(sliders(page)).toHaveCount(2);
  await setVolume(page, "MIDI piano", 0);
  await setVolume(page, "Original", 1);
  const clickedSolo = Date.now();
  await button(page, "Play").click();
  await songPast(page, 1.5, 10);
  const lowered = { from: Date.now(), to: 0 };
  await setVolume(page, "Original", 0.3);
  lowered.to = Date.now();
  await page.waitForTimeout(1500);
  const solo = (await sound.heard()).unbroken(clickedSolo);
  const start = beginningOf(isolated, { heard: solo, ...early, about: clickedSolo + 200 }).at;
  const original = (from: number, to: number) => {
    const part = { from: (from - start) / 1000, to: (to - start) / 1000 };
    return volumesOf([isolated], { heard: solo, began: start, ...part }).volumes[0] ?? 0;
  };
  expect(original(start + 100, lowered.from)).toBeCloseTo(1, 2);
  expect(original(lowered.to + 150, lowered.to + 1400)).toBeLessThan(0.5);
  expect(original(lowered.to + 150, lowered.to + 1400)).toBeGreaterThan(0.02);
});

test("One click on the name of a sound turns it off or on again, so that I can quickly compare the original with the MIDI piano", async ({
  page,
  armonic,
  sound,
}) => {
  await openSong(page, armonic, "The same ten seconds", SOLO);
  await setVolume(page, "Original", 1);
  const levels = () => Promise.all(["Original", "MIDI piano"].map((name) => volumeOf(page, name)));
  const chosen = await levels();
  const [original, midiPiano] = [soundName(page, "Original"), soundName(page, "MIDI piano")];
  await expect(original).toHaveAttribute("aria-pressed", "true");
  await original.click();
  await expect(original).toHaveAttribute("aria-pressed", "false");
  await caption(page, "Only the MIDI piano");
  const findMidi = await learnMidi(page, sound, 5);

  await original.click();
  await midiPiano.click();
  await caption(page, "Original, MIDI piano, original again, and then neither");
  const clicked = Date.now();
  await button(page, "Play").click();
  const changes = [Date.now()];
  const change = async (...names: (typeof original)[]) => {
    await page.waitForTimeout(1600);
    for (const name of names) {
      await name.click();
    }
    changes.push(Date.now());
  };
  await change(original, midiPiano);
  await change(original, midiPiano);
  await change(original);
  await page.waitForTimeout(1500);
  const heard = (await sound.heard()).unbroken(clicked);
  // Their sliders stay where they are.
  expect(await levels()).toEqual(chosen);

  const [piano = new Float32Array()] = await openFiles(page, [PIANO], heard.rate);
  const began = beginningOf(piano, { heard, from: 0.1, to: 1.3, about: clicked + 200 }).at;
  const after = (change: number) => {
    const from = Math.max(0.1, ((changes[change] ?? 0) - began) / 1000 + 0.15);
    return { heard, began, from, to: from + 1.2 };
  };
  const midi = findMidi(after(1));
  const [first, second, third] = [0, 1, 2].map((i) => volumesOf([piano, midi], after(i)).volumes);
  expect(first).toEqual([about(1, 2), about(0, 2)]);
  expect(second).toEqual([about(0, 2), about(1, 2)]);
  expect(third).toEqual([about(1, 2), about(0, 2)]);
  const last = changes.at(-1) ?? 0;
  expect(heard.level(last + 250, last + 1400), "neither of them").toBeLessThan(SILENCE);
});

test("With the MIDI piano off, I hear exactly the original, from the first sample to the last", async ({
  page,
  armonic,
  sound,
}) => {
  await openSong(page, armonic, "Only the original", SOLO);
  await setVolume(page, "Original", 1);
  await soundName(page, "MIDI piano").click();
  const clicked = await playToTheEnd(page);
  const heard = (await sound.heard()).unbroken(clicked);
  const [piano = new Float32Array()] = await openFiles(page, [PIANO], heard.rate);
  const began = beginningOf(piano, { heard, from: 0.1, to: 4, about: clicked + 200 }).at;
  const left = heard.without([piano], began);
  // The notes still go to the MIDI piano, which keeps the browser busy. Nobody may hear that.
  const loudest = left
    .mono(began, began + 9900)
    .reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  expect(loudest, "the largest difference").toBeLessThan(0.003);
});

test("Armonic remembers the volumes for the next song", async ({ page, armonic, sound }) => {
  await openSong(page, armonic, "First song", MIX);
  await look(page);
  await setVolume(page, "Backing track", 0.3);
  await setVolume(page, "Isolated piano", 1);
  await soundName(page, "MIDI piano").click();
  const values = () => Promise.all(IN_MIX.map((name) => volumeOf(page, name)));
  const chosen = await values();
  await look(page);

  const isAsChosen = async () => {
    expect(await values()).toEqual(chosen);
    await expect(soundName(page, "Backing track")).toHaveAttribute("aria-pressed", "true");
    await expect(soundName(page, "MIDI piano")).toHaveAttribute("aria-pressed", "false");
  };
  await openSong(page, armonic, "Second song", MIX);
  await isAsChosen();
  await look(page);
  const clicked = Date.now();
  await button(page, "Play").click();
  await songPast(page, 3, 10);
  const heard = (await sound.heard()).unbroken(clicked);
  const [backing, piano] = await openFiles(page, [BAND, PIANO], heard.rate);
  if (!backing || !piano) {
    throw new Error("The files can't be opened");
  }
  const part = { heard, from: 0.1, to: 2.5 };
  const began = beginningOf(piano, { ...part, about: clicked + 200 }).at;
  const [soft = 1, full] = volumesOf([backing, piano], { ...part, began }).volumes;
  expect(full).toBeCloseTo(1, 1);
  expect(soft).toBeLessThan(0.3);
  expect(soft).toBeGreaterThan(0.02);
  // Without the band, whose hiss is too high to compare, there's nothing but the piano.
  const midi = heard.without([backing.map((value) => value * soft), piano], began);
  expect(midi.level(began + 100, began + 2500), "the MIDI piano is off").toBeLessThan(-50);

  // Solo piano has an original instead. Its MIDI piano is the same one.
  await openSong(page, armonic, "Third song", SOLO);
  await expect(soundName(page, "Original")).toHaveAttribute("aria-pressed", "true");
  await expect(soundName(page, "MIDI piano")).toHaveAttribute("aria-pressed", "false");
  await look(page);
});

test("The original and the MIDI piano sound at the same moment, also after pausing and jumping", async ({
  page,
  armonic,
  sound,
}) => {
  // The recording is a metronome, which clicks whenever a note begins. Its clicks are so high, and
  // the notes so low, that both can be measured separately in the same sound.
  const starts = [0.4, 1.3, 2.05, 3.1, 3.9, 4.8, 5.75, 6.5, 7.6, 8.4, 9.3];
  const notes = tune("C3 E3 G3 C4 B3 G3 F3 D3 G3 E3 C3", starts, 0.25, 90);
  const [seconds, rate] = [10.5, 44_100];
  const original = writeFlac([metronome(starts, seconds, rate)], rate);
  await openSong(page, armonic, "Metronome", { notes, seconds, recording: { original } });
  await setVolume(page, "Original", 1);
  const played: { clicked: number; place: number; until: number }[] = [];
  const playFrom = async (place: number, begin: () => Promise<void>) => {
    const clicked = Date.now();
    await begin();
    await page.waitForTimeout(3300);
    played.push({ clicked, place, until: Date.now() });
  };
  await playFrom(0, () => button(page, "Play").click());
  await button(page, "Pause").click();
  const paused = await place(page, seconds);
  await page.waitForTimeout(700);
  await playFrom(paused, () => button(page, "Play").click());
  await playFrom(2.5, () => jumpTo(page, 2.5 / seconds));
  const heard = await sound.heard();

  const [clicks, piano] = [heard.high(), heard.low()];
  const recording = metronome(starts, seconds, heard.rate);
  for (const { clicked, place, until } of played) {
    // On a busy computer, a click takes a while. So this looks for the moment when it played on.
    const about = clicked + 150 - place * 1000;
    const part = { from: place, to: place + 2.5, within: 2000 };
    const { at: began } = beginningOf(recording, { heard: clicks, ...part, about });
    const complete = starts
      .filter((start) => start > place + 0.25)
      .map((start) => began + start * 1000)
      .filter((at) => at < until - 400);
    expect(complete.length).toBeGreaterThanOrEqual(2);
    const late = complete.map(
      (at) => piano.onset(at - 250, at + 250) - clicks.onset(at - 250, at + 250),
    );
    const description = late.map((ms) => ms.toFixed(1)).join(", ");
    test.info().annotations.push({ type: "late", description: `${description} ms` });
    for (const ms of late) {
      expect(Math.abs(ms), `the notes come ${description} ms after the clicks`).toBeLessThan(10);
    }
  }
});

test("When I switch to another tab, the music goes on without stumbling. When I come back, the notes are where they should be", async ({
  page,
  armonic,
  sound,
  context,
}) => {
  const tabs = await letTabsHide(page);
  const seconds = 60;
  // The recording has a note every half a second, and the MIDI piano joins in every two seconds.
  const box = "C5 E5 G5 B5 C6 B5 G5 E5".split(" ");
  const melody = Array.from({ length: 118 }, (_, i) => box[i % box.length]).join(" ");
  const recorded = tune(
    melody,
    Array.from({ length: 118 }, (_, i) => 0.5 + i / 2),
  );
  // No name comes back while the last note with it may still be on the page.
  const names = "C4 E4 G4 B4 A4 F4 D4 G3".split(" ");
  const starts = Array.from({ length: 28 }, (_, i) => 1.5 + 2 * i);
  const notes = starts.flatMap((start, i) => tune(names[i % 8] ?? "", [start], 0.3));
  const rate = 44_100;
  const original = writeFlac([musicBox(recorded, seconds, rate)], rate);
  await openSong(page, armonic, "Behind another tab", { notes, seconds, recording: { original } });
  await setVolume(page, "Original", 1);
  const read = await watch(page);
  const clicked = Date.now();
  await button(page, "Play").click();
  await songPast(page, 2, seconds);

  await caption(page, "Now I switch to another tab, and nobody sees this page");
  await tabs.hide();
  const left = Date.now();
  const other = await context.newPage();
  await other.waitForTimeout(8000);
  await other.close();
  const back = Date.now();
  await tabs.show();
  await page.waitForTimeout(3000);
  const [now, seen] = [Date.now(), await read()];
  const heard = (await sound.heard()).unbroken(clicked);

  const recording = musicBox(recorded, seconds, heard.rate);
  const began = beginningOf(recording, { heard, from: 0.4, to: 2, about: clicked + 200 }).at;
  const midi = heard.without([recording], began);
  let joined = 0;
  for (const { start } of notes) {
    const due = began + start * 1000;
    if (due + 2000 < now) {
      expect(Math.abs(midi.onset(due - 200, due + 200) - due), `at ${start} s`).toBeLessThan(15);
      // In between, there's nothing but the recording, and nothing of it is missing.
      const rest = midi.level(due + 1100, due + 1900);
      expect(rest, `after the note at ${start} s`).toBeLessThan(SILENCE);
      joined += due > left && due < back ? 1 : 0;
    }
  }
  expect(joined, "notes while the page was hidden").toBeGreaterThanOrEqual(3);

  const pictures = seen.pictures.filter(({ at }) => at > left + 100 && at < back);
  expect(pictures, "pictures while the page was hidden").toHaveLength(0);
  const visible = seen.pictures.filter(({ at }) => at > back + 100 && at < now);
  expect(visible.length).toBeGreaterThan(20);
  for (const { at, place } of visible) {
    const inSong = (at - heard.latency - began) / 1000;
    expect(Math.abs(place * seconds - inSong), "the place on the strip").toBeLessThan(0.1);
  }
  // The next note falls as usual, and touches its key when someone hears it.
  const audible = (start: number) => began + start * 1000 + heard.latency;
  const next = starts.findIndex((start) => audible(start) > back + 500);
  const arrived = new Seen(visible).arrival(names[next % 8] ?? "").at;
  expect(Math.abs(arrived - audible(starts[next] ?? 0)), "the next note").toBeLessThan(40);
});

/** Counts the pieces of sound that have arrived, and their bytes. */
function countSound(page: Page) {
  const arrived = { pieces: 0, bytes: 0 };
  page.on("requestfinished", async (request) => {
    if (/\/api\/songs\/\w+\/(backing|piano|original)/.test(request.url())) {
      arrived.pieces += 1;
      arrived.bytes += (await request.sizes()).responseBodySize;
    }
  });
  return arrived;
}

test("A song of 30 minutes starts to play within two seconds, just like a short one, because Armonic loads the sound in pieces", async ({
  page,
  armonic,
  sound,
}) => {
  // Every minute has a pitch of its own, so that a test can hear where it is.
  const [seconds, rate, perNote] = [1800, 22_050, 5];
  const inFrames = (key: number) => {
    const note = musicBox([{ key, start: 0 }], (perNote * 4096) / rate, rate);
    return Array.from({ length: perNote }, (_, i) =>
      numbers(note.subarray(i * 4096, (i + 1) * 4096)),
    );
  };
  const minutes = Array.from({ length: 30 }, (_, minute) => inFrames(48 + minute));
  const frames = Array.from({ length: Math.floor((seconds * rate) / 4096) }, (_, i) => {
    const minute = minutes[Math.floor((i * 4096) / rate / 60)] ?? [];
    return [minute[i % perNote] ?? Buffer.alloc(8192)];
  });
  const long = packFrames(frames, rate);
  // The MIDI file has the same notes, and three more to each of them, like a real long song.
  const apart = (perNote * 4096) / rate;
  const notes = Array.from({ length: 1930 }, (_, i) => i * apart).flatMap((start) =>
    [0, -12, -8, -5].map((below) => {
      const key = 48 + Math.floor(start / 60) + below;
      return { key, velocity: below ? 40 : 90, start, end: start + 0.4 };
    }),
  );
  await addFinishedSong(page, armonic, "Half an hour", {
    ...{ notes, seconds, recording: { backing: long, piano: long } },
  });
  await addFinishedSong(page, armonic, "Ten seconds", MIX);

  /** How many milliseconds it takes until there's a sound. Before that, it has to be silent. */
  const timeToSound = async (what: string, act: () => Promise<void>) => {
    const from = Date.now();
    await act();
    await page.waitForTimeout(2200);
    const late = (await sound.heard()).onset(from, from + 2200) - from;
    const description = `${what}: ${late.toFixed(0)} ms`;
    test.info().annotations.push({ type: "until there's a sound", description });
    return late;
  };
  const openAndPlay = (title: string) => async () => {
    await song(page, title).getByRole("link", { name: "Open" }).click();
    await button(page, "Play").click();
  };
  /** The time only counts from here on, because the list isn't a part of opening a song. */
  const backToList = async () => {
    await page.getByRole("link", { name: "Songs" }).click();
    await expect(page.getByRole("heading", { name: "Songs" })).toBeVisible();
  };
  // Only the recording counts here. The notes of the MIDI piano are always there from the start.
  await song(page, "Ten seconds").getByRole("link", { name: "Open" }).click();
  await soundName(page, "MIDI piano").click();
  await backToList();

  expect(await timeToSound("Ten seconds", openAndPlay("Ten seconds"))).toBeLessThan(2000);
  await button(page, "Pause").click();
  await backToList();
  const loaded = countSound(page);
  expect(await timeToSound("Half an hour", openAndPlay("Half an hour"))).toBeLessThan(2000);
  await expect(time(page)).toHaveText(/ \/ 30:00$/);
  expect(loaded.bytes).toBeGreaterThan(0);
  expect(loaded.bytes, "bytes loaded, of all bytes").toBeLessThan(2 * long.length * 0.05);

  // The same for a place that's far away: 25 minutes and 20 seconds
  await button(page, "Pause").click();
  await look(page);
  const jumped = Date.now();
  const late = await timeToSound("After a jump", async () => {
    await jumpTo(page, (25 * 60 + 20) / seconds);
    await button(page, "Play").click();
  });
  expect(late).toBeLessThan(2000);
  // The first sound may be the rest of a note, so this looks at the next one.
  const heard = await sound.heard();
  const next = heard.onset(jumped + late + 300, jumped + late + 1600);
  expect(Math.abs(heard.centsFrom(48 + 25, next + 30, next + 230))).toBeLessThan(40);
  await expect(time(page)).toHaveText(/^25:2\d /);
  await look(page);
});

/** A minute and a half, with a note every second in the recording and the MIDI file. */
function everySecond() {
  const [seconds, rate] = [90, 44_100];
  const scale = "C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5 G5 F5 E5 D5 C5 B4 A4 G4 F4 E4 D4".split(
    " ",
  );
  const starts = Array.from({ length: 88 }, (_, i) => 1 + i);
  const notes = starts.flatMap((start, i) => tune(scale[i % scale.length] ?? "", [start], 0.4));
  const recording = { original: writeFlac([musicBox(notes, seconds, rate)], rate) };
  return { notes, seconds, recording };
}

test.describe("on a bad connection", () => {
  const test = testWithConnection;
  test.use({ expectedProblems: [/Failed to load resource/] });

  test("If the connection breaks while a song plays, the music waits and I see why. When the connection is back, I can go on from the same place", async ({
    page,
    armonic,
    connection,
    sound,
  }) => {
    const about = everySecond();
    const { seconds, notes } = about;
    const arrived = countSound(page);
    await openSong(page, armonic, "Through a tunnel", about);
    const read = await watch(page);
    await button(page, "Play").click();
    await songPast(page, 2, seconds);
    // The first half minute
    await expect.poll(() => arrived.pieces).toBeGreaterThanOrEqual(10);
    await caption(page, "The connection breaks. What's already here goes on");
    connection.cut();
    // That saves some time until the end of what's here.
    const [before, clicked] = [await place(page, seconds), Date.now()];
    await jumpTo(page, 20 / seconds);
    const took = (Date.now() - clicked) / 1000;
    await songPast(page, 22, seconds);
    const reason = page.getByText("The connection to Armonic is broken");
    await expect(reason).toHaveCount(0);
    await expect(reason).toBeVisible({ timeout: 20_000 });
    await expect(button(page, "Pause")).toBeVisible();
    const waitedAt = await place(page, seconds);
    await page.waitForTimeout(2000);
    expect(await place(page, seconds)).toBeCloseTo(waitedAt, 1);
    const [now, silent] = [Date.now(), await sound.heard()];
    expect(silent.level(now - 1000, now), "while it waits").toBeLessThan(SILENCE);

    await caption(page, "The connection is back");
    const restored = Date.now();
    connection.restore();
    await songPast(page, waitedAt + 3, seconds);
    await expect(reason).toHaveCount(0);
    const [seen, heard] = [await read(), await sound.heard()];
    // On the screen, the song only jumped when I wanted it to. It played on until the click worked.
    const [jump = 0, ...others] = seen.jumps(seconds);
    expect(others).toEqual([]);
    expect(jump).toBeLessThan(20 - before + 0.5);
    expect(jump).toBeGreaterThan(20 - before - took - 0.5);
    const moving = seen.pictures.find(
      ({ at, place }) => at > restored && place * seconds > waitedAt + 0.05,
    );
    // And what can be heard is at the same place.
    const recording = musicBox(notes, seconds, heard.rate);
    const part = { from: waitedAt + 0.5, to: waitedAt + 2.5 };
    const expected = moving ? moving.at - moving.place * seconds * 1000 : 0;
    const { at, likeness } = beginningOf(recording, { heard, ...part, about: expected });
    expect(likeness).toBeGreaterThan(0.3);
    expect(Math.abs(at + heard.latency - expected), "in milliseconds").toBeLessThan(150);
  });
});

test.describe("when the audio files disappear", () => {
  test.use({ expectedProblems: [/status of 503/] });

  test("If the folder with the audio files disappears while a song plays, I see that too, and can go on when it's back", async ({
    page,
    armonic,
  }) => {
    const about = everySecond();
    await openSong(page, armonic, "Unplugged", about);
    await button(page, "Play").click();
    await songPast(page, 1, about.seconds);
    await caption(page, "The network drive disappears, and I jump ahead");
    await armonic.run(`mv ${DRIVE} /mnt/gone && install --directory --owner node ${DRIVE}`);
    await jumpTo(page, 60 / about.seconds);
    const reason = page.getByText("The folder with the audio files can't be reached");
    await expect(reason).toBeVisible();
    await look(page);
    // Someone may also stop waiting, and go on later.
    await button(page, "Pause").click();
    await expect(reason).toHaveCount(0);
    await armonic.run(`rm -r ${DRIVE} && mv /mnt/gone ${DRIVE}`);
    await caption(page, "The network drive is back");
    await button(page, "Play").click();
    await songPast(page, 62, about.seconds);
    await expect(reason).toHaveCount(0);
  });
});

test("After a click on a volume, the space bar and the arrow keys still belong to the song", async ({
  page,
  armonic,
}) => {
  await openSong(page, armonic, "Hands on the keyboard", everySecond());
  // The same goes for the speed.
  await setSpeed(page, 150);
  await expect(speed(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  expect(await place(page, 90)).toBeCloseTo(5, 0);
  await expect(speed(page)).toHaveValue("150");

  await jumpTo(page, 20 / 90);
  await setVolume(page, "MIDI piano", 0.5);
  await expect(slider(page, "MIDI piano")).toBeFocused();
  const value = await volumeOf(page, "MIDI piano");
  const before = await place(page, 90);
  for (const [key, seconds] of [
    ["ArrowRight", 5],
    ["ArrowLeft", 0],
  ] as const) {
    await page.keyboard.press(key);
    expect(await place(page, 90)).toBeCloseTo(before + seconds, 0);
    expect(await volumeOf(page, "MIDI piano"), key).toBe(value);
    await look(page);
  }
  await page.keyboard.press("Space");
  await expect(button(page, "Pause")).toBeVisible();
  await look(page);
  // The other two arrow keys have nothing else to do, so they change the volume.
  await page.keyboard.press("ArrowUp");
  expect(await volumeOf(page, "MIDI piano")).toBeGreaterThan(value);
  await look(page);
});
