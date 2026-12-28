import type { Page } from "@playwright/test";
import { expect, test } from "./armonic";
import { caption, cut, look } from "./film";
import { metronome, musicBox, writeFlac } from "./flac";
import { type Note, tune } from "./midi";
import type { Heard } from "./sound";
import {
  button,
  jumpTo,
  openSong,
  Seen,
  setSpeed,
  setVolume,
  songPast,
  strip,
  watch,
} from "./study-page";

// Slow music takes a while: these tests play for half a minute each.
test.describe.configure({ timeout: 90_000 });

const RATE = 44_100;
/** The same names over and over again, one for each of these moments. */
const repeat = (names: string, starts: number[]) => {
  const all = names.split(" ");
  return starts.map((_, i) => all[i % all.length]).join(" ");
};
const every = (seconds: number, from: number, to: number) =>
  Array.from({ length: Math.ceil((to - from) / seconds) }, (_, i) => from + i * seconds);

/** When the sound of this place was made, for every time that the song has passed it. */
const momentsAt = (seen: Seen, heard: Heard, place: number) =>
  seen.passed(place).map((at) => at - heard.latency);

test("I can change the speed between 25% and 200% while the song plays, and the pitch stays the same", async ({
  page,
  armonic,
  sound,
}) => {
  // The recording and the MIDI piano take turns, so that both can be heard separately.
  const seconds = 45;
  const starts = every(0.5, 0.5, 44);
  const [odd, even] = [1, 0].map((rest) => starts.filter((_, i) => i % 2 === rest));
  const recorded = tune(repeat("C4 G4 E4 A4", even ?? []), even ?? []);
  const played = tune(repeat("D5 B5 G5 E5", odd ?? []), odd ?? [], 0.1, 100);
  const original = writeFlac([musicBox(recorded, seconds, RATE)], RATE);
  // The laptop has heard the recorded notes too. Here they're too soft to hear them twice.
  const notes = [...played, ...recorded.map((note) => ({ ...note, velocity: 1 }))];
  await openSong(page, armonic, "At every speed", { notes, seconds, recording: { original } });
  await setVolume(page, "Original", 1);
  const read = await watch(page);
  await button(page, "Play").click();
  await songPast(page, 1.2, seconds);
  await look(page);
  const parts: { percent: number; from: number; to: number }[] = [];
  for (const [percent, wait, words] of [
    [25, 5000, "Only a quarter as fast"],
    [50, 3300, "Half as fast"],
    [200, 2000, "Twice as fast"],
    [100, 2000, "As fast as the recording"],
  ] as const) {
    await setSpeed(page, percent);
    await caption(page, words);
    const from = Date.now();
    await page.waitForTimeout(wait);
    parts.push({ percent, from, to: Date.now() });
  }
  await cut(page);
  const [seen, heard] = [await read(), await sound.heard()];

  // The song never stood still, and never jumped.
  expect(seen.jumps(seconds)).toEqual([]);
  for (const { percent, from, to } of parts) {
    const apart = 500 / (percent / 100);
    const onsets = starts.flatMap((start, i) => {
      const note = [recorded, played][i % 2]?.[Math.floor(i / 2)];
      return momentsAt(seen, heard, start / seconds)
        .filter((due) => note && due > from + 300 && due < to - 250)
        .map((due) => {
          const at = heard.attack(due - Math.min(200, apart * 0.4), due + 100);
          // On a busy computer, the picture may be late. The tempo has its own limit below.
          expect(Math.abs(at - due), `at ${percent}%, the note at ${start} s`).toBeLessThan(100);
          const cents = heard.centsFrom(note?.key ?? 0, at + 25, at + 175);
          // A third of the way to the next key. If the song simply ran slower, it would be an octave.
          expect(Math.abs(cents), `the pitch at ${percent}%`).toBeLessThan(35);
          return at;
        });
    });
    expect(onsets.length, `notes at ${percent}%`).toBeGreaterThanOrEqual(2);
    for (const [i, at] of onsets.entries()) {
      if (i > 0) {
        expect(Math.abs(at - (onsets[i - 1] ?? 0) - apart), `at ${percent}%`).toBeLessThan(20);
      }
    }
  }
});

test("The original and the MIDI piano stay within 20 ms of each other, at every speed and also after pausing, jumping and looping", async ({
  page,
  armonic,
  sound,
}) => {
  // The recording is a metronome, which clicks whenever a note begins. Its clicks are so high, and
  // the notes so low, that both can be measured separately in the same sound. For the high speeds,
  // there's more time between the notes, so that each of them begins in silence.
  const seconds = 60;
  const starts = [...every(0.45, 0.5, 12), ...every(0.9, 13, 59)];
  const notes = tune(repeat("C3 E3 G3 D3 B3 F3", starts), starts, 0.2, 90);
  const original = writeFlac([metronome(starts, seconds, RATE)], RATE);
  await openSong(page, armonic, "Metronome", { notes, seconds, recording: { original } });
  await setVolume(page, "Original", 1);
  const read = await watch(page);
  const played: { what: string; from: number; to: number }[] = [];
  const listen = async (what: string, wait: number) => {
    await caption(page, `The metronome and the notes ${what}`);
    const from = Date.now();
    await page.waitForTimeout(wait);
    played.push({ what, from, to: Date.now() });
  };
  await setSpeed(page, 25);
  await button(page, "Play").click();
  await listen("at 25%", 4600);
  await setSpeed(page, 50);
  await listen("at 50%", 2600);
  await button(page, "Pause").click();
  await setSpeed(page, 75);
  await button(page, "Play").click();
  await listen("at 75%, after a pause", 2400);
  await jumpTo(page, 13.3 / seconds);
  await setSpeed(page, 125);
  await listen("at 125%, after a jump", 2400);
  await setSpeed(page, 150);
  await listen("at 150%", 2200);
  await setSpeed(page, 200);
  await listen("at 200%", 2000);
  await setSpeed(page, 50);
  await jumpTo(page, 6 / seconds);
  await button(page, "Passage begins here").click();
  await page.waitForTimeout(1500);
  await button(page, "Passage ends here").click();
  await listen("at 50%, in a passage that repeats", 4500);
  await cut(page);
  const [seen, heard] = [await read(), await sound.heard()];

  const [clicks, piano] = [heard.high(), heard.low()];
  for (const { what, from, to } of played) {
    const late = starts
      .flatMap((start) => momentsAt(seen, heard, start / seconds))
      .filter((due) => due > from + 350 && due < to - 250)
      .map((due) => {
        const click = clicks.attack(due - 200, due + 200);
        const half = clicks.halfway(due - 200, due + 200);
        expect(half - click, `half of a click is over, ${what}`).toBeLessThan(12);
        return piano.onset(due - 200, due + 200) - click;
      });
    const description = `${what}: ${late.map((ms) => ms.toFixed(1)).join(", ")} ms`;
    test.info().annotations.push({ type: "late", description });
    expect(late.length, description).toBeGreaterThanOrEqual(2);
    for (const ms of late) {
      expect(Math.abs(ms), `the notes after the clicks ${description}`).toBeLessThan(20);
    }
  }
});

/**
 * A recording of these notes. Behind them, it has a high tone that never stops. Wherever the sound
 * has a gap, that tone has one too.
 */
function withTone(notes: Note[], seconds: number) {
  const tone = (i: number) => 0.05 * Math.sin((2 * Math.PI * 9000 * i) / RATE);
  return writeFlac([musicBox(notes, seconds, RATE).map((value, i) => value + tone(i))], RATE);
}

/** Checks that the tone never gets softer, not even for as many milliseconds as `atOnce`. */
function expectNoGap(heard: Heard, from: number, to: number, atOnce = 5) {
  const high = heard.high();
  const levels = Array.from({ length: Math.floor((to - from) / 2) }, (_, i) =>
    high.level(from + 2 * i, from + 2 * i + atOnce),
  );
  // Even if it's gone for most of the time, its usual volume isn't silence.
  const usual = levels.toSorted((a, b) => b - a)[Math.floor(levels.length / 20)] ?? 0;
  const gaps = levels.flatMap((level, i) => (level < usual - 3 ? [2 * i] : []));
  const where = `${gaps.length * 2} ms without the tone that never stops, from ${gaps[0]} ms on`;
  expect(gaps.length, where).toBe(0);
}

/** Where the passage begins and ends on the strip, from 0 to 1. */
async function passageOn(page: Page) {
  const [whole, part] = [
    await strip(page).boundingBox(),
    await strip(page).getByTestId("passage").boundingBox(),
  ];
  if (!whole || !part) {
    throw new Error("There's no passage on the strip");
  }
  const from = (part.x - whole.x) / whole.width;
  return { from, to: from + part.width / whole.width };
}

test("I can mark the beginning and the end of a passage. It repeats without a gap until I turn that off", async ({
  page,
  armonic,
  sound,
}) => {
  const seconds = 20;
  const starts = every(0.5, 0.5, 19);
  const notes = tune(repeat("C4 D4 E4 F4 G4 A4 B4 C5", starts), starts, 0.3);
  const recording = { original: withTone(notes, seconds) };
  await openSong(page, armonic, "Once more", { notes, seconds, recording });
  await setVolume(page, "Original", 1);
  const read = await watch(page);
  await button(page, "Play").click();
  await songPast(page, 1.95, seconds);
  await caption(page, "One click marks the beginning, and another one the end");
  await button(page, "Passage begins here").click();
  await page.waitForTimeout(1900);
  await button(page, "Passage ends here").click();
  const marked = Date.now();
  const again = button(page, "Repeat the passage");
  await expect(again).toHaveAttribute("aria-pressed", "true");
  const { from, to } = await passageOn(page);
  // Both marks are right before a note. So the passage repeats in rhythm.
  const long = Math.round((to - from) * seconds * 2) / 2;
  expect((to - from) * seconds).toBeCloseTo(long, 1);
  expect(long).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(3300 * long);
  const turnedOff = Date.now();
  await again.click();
  await expect(again).toHaveAttribute("aria-pressed", "false");
  await songPast(page, to * seconds + 1, seconds);
  await caption(page, "Now it doesn't repeat any more");
  await cut(page);
  const [seen, heard] = [await read(), (await sound.heard()).unbroken(marked)];

  const looping = new Seen(seen.pictures.filter(({ at }) => at > marked + 400 && at < turnedOff));
  const jumps = looping.jumps(seconds);
  expect(jumps.length, "times that it began again").toBeGreaterThanOrEqual(2);
  for (const jump of jumps) {
    expect(jump).toBeCloseTo(-long, 0);
  }
  // One look at the picture says when the rounds are. After that, only the sound counts: every
  // note has to come again in every round.
  const low = heard.low();
  const inside = notes.filter(({ start }) => start > from * seconds && start < to * seconds);
  const last = inside.at(-1)?.start ?? 0;
  const [seenAt = 0] = momentsAt(looping, heard, last / seconds);
  const first = low.onset(seenAt - 200, seenAt + 200);
  for (const { key, start } of inside) {
    const rounds = Array.from(
      { length: 20 },
      (_, i) => first + (start - last + i * long) * 1000,
    ).filter((due) => due > marked + 400 && due < turnedOff - 300);
    expect(rounds.length, "rounds").toBeGreaterThanOrEqual(2);
    const onsets = rounds.map((due) => low.onset(due - 100, due + 100));
    for (const [i, at] of onsets.entries()) {
      expect(Math.abs(at - (rounds[i] ?? 0)), `the note at ${start} s`).toBeLessThan(30);
      expect(Math.abs(at - (onsets[0] ?? 0) - i * long * 1000), "in rhythm").toBeLessThan(5);
      expect(Math.abs(low.centsFrom(key, at + 30, at + 230)), "its pitch").toBeLessThan(40);
    }
  }
  expectNoGap(heard, marked + 500, turnedOff);
  // After that, the song simply goes on.
  const after = new Seen(seen.pictures.filter(({ at }) => at > turnedOff + 200));
  expect(after.jumps(seconds)).toEqual([]);
  await expect(strip(page).getByTestId("passage")).toBeVisible();
});

test("A long passage goes back to its beginning without a gap too, although that was played a while ago", async ({
  page,
  armonic,
  sound,
}) => {
  const seconds = 30;
  const starts = every(0.5, 0.5, 29);
  const notes = tune(repeat("C4 D4 E4 F4 G4 A4 B4 C5", starts), starts, 0.3);
  const recording = { original: withTone(notes, seconds) };
  // Each piece takes a moment to arrive, like from a slow network drive.
  await page.route(/\/api\/songs\/\w+\/piano\/\d+$/, async (route) => {
    await new Promise((over) => setTimeout(over, 300));
    await route.continue();
  });
  await openSong(page, armonic, "From the top", { notes, seconds, recording });
  await setVolume(page, "Original", 1);
  const read = await watch(page);
  await button(page, "Play").click();
  await songPast(page, 1, seconds);
  await button(page, "Passage begins here").click();
  await setSpeed(page, 200);
  await caption(page, "The passage gets long");
  await songPast(page, 18, seconds);
  await setSpeed(page, 100);
  await page.waitForTimeout(500);
  const marking = Date.now();
  await button(page, "Passage ends here").click();
  await page.waitForTimeout(2500);
  const { from, to } = await passageOn(page);
  await cut(page);
  const [seen, heard] = [await read(), (await sound.heard()).unbroken(marking - 200)];

  // Without a passage, Armonic only keeps the last ten seconds, and the piece of three seconds around them.
  const long = (to - from) * seconds;
  expect(long).toBeGreaterThan(14);
  const after = new Seen(seen.pictures.filter(({ at }) => at > marking - 200));
  expect(after.jumps(seconds)).toEqual([expect.closeTo(-long, 0)]);
  // It jumps right after the click, and not at the end of a wave. Within 5 ms, one part of the tone
  // then turns into another, and that may cost a little of its volume.
  expectNoGap(heard, marking - 200, marking + 2500, 10);
  // The first note is over before the next picture. One look says when the second one is due, and
  // after that, only the sound counts.
  const low = heard.low();
  const second = starts.findIndex((start) => start > from * seconds + 0.3);
  const [due = 0] = momentsAt(after, heard, (starts[second] ?? 0) / seconds);
  const began = low.onset(due - 200, due + 200);
  for (const [i, { key, start }] of notes.slice(second, second + 3).entries()) {
    const at = low.onset(began + i * 500 - 100, began + i * 500 + 100);
    expect(Math.abs(at - began - i * 500), `the note at ${start} s`).toBeLessThan(5);
    expect(Math.abs(low.centsFrom(key, at + 30, at + 230)), "its pitch").toBeLessThan(40);
  }
});
