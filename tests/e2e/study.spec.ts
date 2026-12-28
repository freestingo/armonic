import { KEYS } from "~/piano/keys";
import { DRIVE, expect, test } from "./armonic";
import { caption, look } from "./film";
import { tune } from "./midi";
import { key, pressAndHold } from "./piano-page";
import { addSong, openSongs, prelude, song } from "./songs-page";
import {
  addFinishedSong,
  button,
  coloursAt,
  difference,
  falling,
  jumpTo,
  keyboard,
  openSong,
  type Picture,
  place,
  pointAt,
  pointIn,
  Seen,
  songPast,
  strip,
  time,
  watch,
} from "./study-page";

/** Below this, in decibels, nobody hears anything. */
const SILENCE = -65;

test("When I open a finished song from the list, I see its notes fall onto a full 88-key piano. Each note reaches its key at the moment it sounds", async ({
  page,
  armonic,
  sound,
}) => {
  // The gaps between them all have a different length, so nothing fits by accident.
  const names = "C4 E4 G4 F♯4 B4 D5 C5";
  const notes = tune(names, [1.2, 2.05, 3.2, 4.1, 5.4, 6.3, 7.2]);
  await openSong(page, armonic, "Seven notes", { notes, seconds: 9 });
  await expect(keyboard(page).getByRole("button")).toHaveCount(88);
  await look(page);

  const read = await watch(page);
  await button(page, "Play").click();
  await page.waitForTimeout(8000);
  const [seen, heard] = [await read(), await sound.heard()];
  for (const { key: midi } of notes) {
    const name = KEYS.find((one) => one.midi === midi)?.name ?? "";
    const { at, middle, onlyFell, fell } = seen.arrival(name);
    expect(Math.abs(middle - (await pointIn(key(page, name))).x), name).toBeLessThan(2);
    expect(onlyFell && fell > 100, `${name} fell`).toBe(true);

    const began = heard.onset(at - heard.latency - 300, at - heard.latency + 300);
    const late = began + heard.latency - at;
    test.info().annotations.push({ type: "late", description: `${name}: ${late.toFixed(1)} ms` });
    expect(Math.abs(late), `${name} sounds ${late} ms after it arrived`).toBeLessThan(40);
    const cents = heard.centsFrom(midi, began + 50, began + 230);
    expect(Math.abs(cents), `${name} is off by ${cents} cents`).toBeLessThan(40);
  }
});

test("While a key is held, it's lit. If its note rings on because of the pedal, the key stays lit faintly. I also see whether the pedal is down", async ({
  page,
  armonic,
  sound,
}) => {
  const notes = [
    ...tune("E4", [1], 1),
    ...tune("C4", [3], 0.8),
    ...tune("G4", [6.2], 0.8), // After the pedal is up again
  ];
  const pedal = [{ start: 2.6, end: 5.4 }];
  await openSong(page, armonic, "With and without the pedal", { notes, pedal, seconds: 8 });
  const read = await watch(page);
  await button(page, "Play").click();
  await page.waitForTimeout(8000);

  const [seen, heard] = [await read(), await sound.heard()];
  // Each key is compared with the sound of its own note. On a busy computer, all sound stands still
  // for a moment now and then. The picture has to follow that.
  const inSong = (name: string, start: number) => {
    const { at } = seen.arrival(name);
    const began = heard.onset(at - 300, at + 300) + heard.latency - start * 1000;
    return (at: number) => (at - began) / 1000;
  };
  const before = Number.NEGATIVE_INFINITY;
  const expectLights = (name: string, start: number, ...lit: [number, string | undefined][]) => {
    expect(seen.lights(name)).toEqual(lit.flatMap(([, light]) => light ?? []));
    const shown = ({ lights }: Picture) => lights[name];
    const wrong = seen.wrong(shown, [[before, undefined], ...lit], inSong(name, start));
    expect(wrong, `pictures with the wrong light on ${name}`).toEqual([]);
  };
  expectLights("E4", 1, [1, "held"], [2, undefined]);
  expectLights("C4", 3, [3, "held"], [3.8, "ringing"], [5.4, undefined]);
  expectLights("G4", 6.2, [6.2, "held"], [7, undefined]);
  const wrong = seen.wrong(
    (picture) => picture.pedal,
    [
      [before, false],
      [2.6, true],
      [5.4, false],
    ],
    inSong("C4", 3),
  );
  expect(wrong, "pictures with the wrong pedal").toEqual([]);

  // What these states look like. The lower part of a white key has no black ones next to it.
  await expect(button(page, "Play")).toBeVisible();
  const lookOf = async (at: number) => {
    await jumpTo(page, at / 8);
    await look(page);
    const [colour] = await coloursAt(page, [await pointIn(key(page, "C4"), 0.5, 0.75)]);
    return colour;
  };
  const dark = await lookOf(0.5);
  const held = difference(await lookOf(3.4), dark);
  const ringing = difference(await lookOf(4.6), dark);
  expect(held).toBeGreaterThan(80);
  expect(ringing).toBeGreaterThan(25);
  expect(ringing).toBeLessThan(held * 0.7);
});

test("A thin strip shows the whole song and where I am in it. When I click or drag on it, I jump there", async ({
  page,
  armonic,
  sound,
}) => {
  // A minute in which every part has notes of its own, with a long silence from 0:20 to 0:40.
  const starts = Array.from({ length: 20 }, (_, i) => i);
  const later = starts.map((start) => 40 + start);
  const notes = [
    ...tune("C3 E3 G3 C4 ".repeat(5).trim(), starts),
    ...tune("C5 E5 G5 C6 ".repeat(5).trim(), later),
  ];
  await openSong(page, armonic, "One minute", { notes, seconds: 60 });
  await expect(time(page)).toHaveText("0:00 / 1:00");
  await look(page);

  const height = (await strip(page).boundingBox())?.height ?? 0;
  expect(height).toBeGreaterThan(20);
  expect(height).toBeLessThan(80);
  const [background] = await coloursAt(page, [await pointIn(strip(page), 0.5, 0.1)]);
  const hasNotes = async (at: number) => {
    const { x, y } = await pointIn(strip(page), at / 60, 0);
    const column = Array.from({ length: height - 4 }, (_, i) => ({ x, y: y + 2 + i }));
    return (await coloursAt(page, column)).some((colour) => difference(colour, background) > 40);
  };
  for (const at of [5.1, 12.1, 19.1, 40.1, 50.1, 59.1]) {
    expect(await hasNotes(at), `notes on the strip at ${at} seconds`).toBe(true);
  }
  for (const at of [25, 30, 38]) {
    expect(await hasNotes(at), `notes on the strip at ${at} seconds`).toBe(false);
  }

  await jumpTo(page, 10.6 / 60);
  await expect(time(page)).toHaveText("0:10 / 1:00");
  expect(await place(page, 60)).toBeCloseTo(10.6, 0);
  await look(page);
  await page.mouse.down();
  for (const second of [20.5, 30.5, 44.6]) {
    await pointAt(page, second / 60);
    await expect(time(page)).toHaveText(`0:${Math.floor(second)} / 1:00`);
  }
  await page.mouse.up();
  await look(page);
  // 45 seconds into the song, an E5 follows.
  await button(page, "Play").click();
  await page.waitForTimeout(900);
  const [now, heard] = [Date.now(), await sound.heard()];
  const began = heard.onset(now - 900, now);
  expect(Math.abs(heard.centsFrom(76, began + 50, began + 230))).toBeLessThan(40);

  // Also while it plays: a jump back to where a G3 comes next.
  await jumpTo(page, 5.7 / 60);
  const jumped = Date.now();
  await page.waitForTimeout(900);
  const after = await sound.heard();
  const next = after.onset(jumped + 60, jumped + 900);
  expect(Math.abs(after.centsFrom(55, next + 50, next + 230))).toBeLessThan(40);
  await expect(button(page, "Pause")).toBeVisible();
});

test("The harder a note was struck, the stronger its colour", async ({ page, armonic }) => {
  const touches = [25, 55, 85, 120];
  const names = ["C4", "E4", "G4", "B4"];
  const notes = names.flatMap((name, i) => tune(name, [1], 1.5, touches[i]));
  await openSong(page, armonic, "From soft to loud", { notes, seconds: 4 });
  await look(page);
  const inside = await Promise.all(names.map((name) => pointIn(falling(page, name))));
  const [background, ...colours] = await coloursAt(page, [
    await pointIn(falling(page, "C4"), -1),
    ...inside,
  ]);
  const strengths = colours.map((colour) => difference(colour, background));
  for (const [i, strength] of strengths.entries()) {
    expect(strength, names[i]).toBeGreaterThan((strengths[i - 1] ?? 20) + 10);
  }
});

test("Every C on the keyboard shows its name. When I point at a falling note, I see its name too, such as F♯4", async ({
  page,
  armonic,
}) => {
  const notes = [...tune("F♯4 A4", [1, 1], 1.2), ...tune("C♯5", [4], 0.6)];
  await openSong(page, armonic, "Names", { notes, seconds: 6 });
  for (const { name } of KEYS) {
    await expect(key(page, name)).toHaveText(/^C\d$/.test(name) ? name : "");
  }
  await expect(key(page, "C4").getByText("C4")).toBeInViewport({ ratio: 1 });
  await look(page);

  const label = page.getByTestId("pointed-note");
  await expect(label).toHaveCount(0);
  for (const name of ["F♯4", "A4"]) {
    await falling(page, name).hover();
    await expect(label).toHaveText(name);
    // Right above the mouse, where nothing covers it
    await expect(label).toBeInViewport({ ratio: 1 });
    const [mouse, shown] = [await pointIn(falling(page, name)), await pointIn(label, 0.5, 1)];
    expect(Math.abs(shown.x - mouse.x), "sideways").toBeLessThan(3);
    expect(mouse.y - shown.y, "above").toBeGreaterThan(0);
    expect(mouse.y - shown.y, "above").toBeLessThan(20);
    await look(page);
  }
  const keys = await keyboard(page).boundingBox();
  await page.mouse.move(40, (keys?.y ?? 0) - 100);
  await expect(label).toHaveCount(0);

  // While the song plays, the note under a resting mouse has its name.
  await page.mouse.move((await pointIn(key(page, "C♯5"))).x, (keys?.y ?? 0) - 60);
  await button(page, "Play").press("Enter");
  await expect(label).toHaveText("C♯5");
  await expect(label).toBeInViewport({ ratio: 1 });
  await expect(label).toHaveCount(0);
});

test("I can play a song, pause it and go on from the same place. Stop takes me back to the beginning", async ({
  page,
  armonic,
  sound,
}) => {
  const seconds = 11;
  // The last one is low, because low notes ring for a long time.
  const notes = [...tune("C4 E4 G4", [0.6, 1.6, 3.6]), ...tune("C3", [4.8], 5, 110)];
  await openSong(page, armonic, "Stop and go", { notes, seconds });
  // Like on a freshly opened page, the first click has to wake up the sound.
  await sound.fallAsleep();
  await button(page, "Play").click();
  // Between the second and the third note
  await songPast(page, 2, seconds);
  await button(page, "Pause").click();
  const paused = Date.now();
  const at = await place(page, seconds);
  await page.waitForTimeout(1200);
  expect(await place(page, seconds)).toBeCloseTo(at, 2);
  const first = await sound.heard();
  expect(first.level(paused + 400, paused + 1100), "silent").toBeLessThan(SILENCE);

  await button(page, "Play").click();
  const resumed = Date.now();
  await songPast(page, 5.8, seconds);
  await button(page, "Pause").click();
  const second = await sound.heard();
  const onset = second.onset(resumed, resumed + (3.6 - at) * 1000 + 300);
  expect(Math.abs(second.centsFrom(67, onset + 50, onset + 230)), "G4").toBeLessThan(40);
  expect(Math.abs(onset - resumed - (3.6 - at) * 1000)).toBeLessThan(200);

  // That was in the middle of a long note, which goes on ringing where it was.
  await page.waitForTimeout(1200);
  const pausedAgain = Date.now();
  await button(page, "Play").click();
  await page.waitForTimeout(700);
  const third = await sound.heard();
  expect(third.level(pausedAgain - 700, pausedAgain - 100), "silent").toBeLessThan(SILENCE);
  expect(third.level(pausedAgain + 250, pausedAgain + 600), "rings on").toBeGreaterThan(-45);
  expect(Math.abs(third.centsFrom(48, pausedAgain + 250, pausedAgain + 600))).toBeLessThan(40);

  await button(page, "Stop").click();
  const stopped = Date.now();
  await expect(time(page)).toHaveText("0:00 / 0:11");
  expect(await place(page, seconds)).toBeCloseTo(0, 2);
  await page.waitForTimeout(1200);
  expect((await sound.heard()).level(stopped + 400, stopped + 1100)).toBeLessThan(SILENCE);
  await button(page, "Play").click();
  const again = Date.now();
  await page.waitForTimeout(1100);
  const last = await sound.heard();
  const beginning = last.onset(again, again + 1000);
  expect(Math.abs(last.centsFrom(60, beginning + 50, beginning + 230)), "C4").toBeLessThan(40);
});

test("One click takes me back five seconds, also while the song plays", async ({
  page,
  armonic,
  sound,
}) => {
  const seconds = 12;
  const names = "C4 D4 E4 F4 G4 A4 B4 C5 D5 E5";
  const starts = Array.from({ length: 10 }, (_, i) => 1 + i);
  const notes = tune(names, starts);
  await openSong(page, armonic, "One note a second", { notes, seconds });
  await jumpTo(page, 7.4 / seconds);
  await look(page);
  const read = await watch(page);
  await button(page, "Play").click();
  await songPast(page, 8.4, seconds);
  await button(page, "Back five seconds").click();
  await page.waitForTimeout(1500);
  await expect(button(page, "Pause")).toBeVisible();
  const [seen, heard] = [await read(), await sound.heard()];
  expect(seen.jumps(seconds)).toEqual([expect.closeTo(-5, 0)]);
  // If it went from 0:08.4 to 0:03.4, an F4 follows. On a busy computer, the click may come later,
  // and then it's the next note. The pictures say when it's due.
  const jump = seen.pictures.findIndex(
    ({ place }, i) => place < (seen.pictures[i - 1]?.place ?? 0),
  );
  const after = new Seen(seen.pictures.slice(jump));
  const reached = (after.pictures[0]?.place ?? 0) * seconds;
  const following = notes.find(({ start }) => start > reached + 0.1);
  const [due = 0] = after.passed((following?.start ?? 0) / seconds);
  const next = heard.onset(due - heard.latency - 200, due - heard.latency + 200);
  const cents = heard.centsFrom(following?.key ?? 0, next + 50, next + 230);
  expect(Math.abs(cents), `the note after ${reached.toFixed(1)} s`).toBeLessThan(40);

  await button(page, "Pause").click();
  await jumpTo(page, 8.5 / seconds);
  await expect(time(page)).toHaveText("0:08 / 0:12");
  await look(page);
  for (const next of ["0:03 / 0:12", "0:00 / 0:12"]) {
    await button(page, "Back five seconds").click();
    await expect(time(page)).toHaveText(next);
    await look(page);
  }
});

test("The space bar plays and pauses, and the arrow keys jump five seconds back or forward", async ({
  page,
  armonic,
}) => {
  const starts = Array.from({ length: 28 }, (_, i) => 0.5 + i);
  const notes = tune("C4 E4 G4 C5 ".repeat(7).trim(), starts);
  await openSong(page, armonic, "Only with the keyboard", { notes, seconds: 30 });
  await caption(page, "From here on, only with the keyboard");
  const { keyboard: press } = page;
  await press.press("ArrowRight");
  await expect(time(page)).toHaveText("0:05 / 0:30");
  await press.press("ArrowRight");
  await expect(time(page)).toHaveText("0:10 / 0:30");
  await press.press("ArrowLeft");
  await expect(time(page)).toHaveText("0:05 / 0:30");
  await look(page);
  const read = await watch(page);
  await press.press("Space");
  await songPast(page, 6.5, 30);
  await press.press("ArrowRight");
  await songPast(page, 12.5, 30);
  await expect(button(page, "Pause")).toBeVisible();
  await press.press("Space");
  await expect(button(page, "Play")).toBeVisible();
  expect((await read()).jumps(30)).toEqual([expect.closeTo(5, 0)]);

  // After a click, the space bar still plays. It doesn't press the same button once more.
  await button(page, "Stop").click();
  await expect(time(page)).toHaveText("0:00 / 0:30");
  await press.press("Space");
  await songPast(page, 1, 30);
  await press.press("Space");
  await expect(button(page, "Play")).toBeVisible();

  // In a menu, the keys belong to the menu.
  const before = await place(page, 30);
  await button(page, "Download").press("Enter");
  await expect(page.getByRole("menuitem", { name: "MIDI file" })).toBeFocused();
  await press.press("ArrowRight");
  await look(page);
  await press.press("Escape");
  expect(await place(page, 30)).toBeCloseTo(before, 2);
});

test("The MIDI piano plays each note as hard and as long as it was played, and lets it ring while the pedal is down", async ({
  page,
  armonic,
  sound,
}) => {
  const notes = [
    ...tune("C4", [0.6], 0.4, 30),
    ...tune("C4", [2], 0.4, 115),
    ...tune("E3", [3.4], 0.2, 110),
    ...tune("E3", [4.6], 1.8, 110),
    ...tune("G3", [7.4], 0.3, 110),
    ...tune("C2 G2 C3 G3 C4 E4 G4 C5 E5 G5", Array(10).fill(10.6), 0.6, 127),
  ];
  const pedal = [{ start: 7.2, end: 9.4 }];
  await openSong(page, armonic, "Soft, hard, short, long, pedal", { notes, pedal, seconds: 12 });
  await button(page, "Play").click();
  const clicked = Date.now();
  await page.waitForTimeout(11_800);
  const heard = await sound.heard();
  // The first note sounds 0.6 seconds into the song. All other times count from there.
  const began = heard.onset(clicked + 100, clicked + 1200) - 600;
  const level = (from: number, to: number) => heard.level(began + from * 1000, began + to * 1000);
  const brightness = (from: number, to: number) =>
    heard.brightness(began + from * 1000, began + to * 1000);

  expect(level(2.02, 2.38)).toBeGreaterThan(level(0.62, 0.98) + 12);
  // Turning up the volume wouldn't change the brightness. A harder strike does.
  expect(brightness(2.02, 2.38)).toBeGreaterThan(brightness(0.62, 0.98) * 1.2);

  expect(level(3.42, 3.58), "short").toBeGreaterThan(-35);
  expect(level(4.1, 4.5), "over soon after a short note").toBeLessThan(SILENCE);
  expect(level(6.2, 6.38), "still held").toBeGreaterThan(-45);
  expect(level(6.95, 7.3), "over soon after a long note").toBeLessThan(SILENCE);

  expect(level(9.1, 9.38), "rings on, 1.5 seconds after its key was let go").toBeGreaterThan(-45);
  expect(level(9.95, 10.4), "over soon after the pedal").toBeLessThan(SILENCE);
  // Ten notes at once, all struck as hard as possible. Above 1, they would distort.
  const highest = [heard.left, heard.right].map((side) =>
    side.reduce((max, value) => Math.max(max, Math.abs(value)), 0),
  );
  expect(level(10.62, 10.9)).toBeGreaterThan(level(2.02, 2.38) + 3);
  expect(Math.max(...highest)).toBeLessThan(1);
});

test("I can click any key and hear it, also while a song plays", async ({
  page,
  armonic,
  sound,
}) => {
  const notes = tune("C3 E3 C3", [0.8, 4, 5.2]);
  await openSong(page, armonic, "Room for more", { notes, seconds: 7 });
  const play = async (name: string, midi: number) => {
    await pressAndHold(page, key(page, name));
    await expect(key(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("note-name")).toHaveText(name);
    await expect(page.getByTestId("note-name")).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(400);
    // The time comes first, because reading the sound takes a moment too.
    const [now, heard] = [Date.now(), await sound.heard()];
    await page.mouse.up();
    expect(heard.delays.at(-1), `delay of ${name}`).toBeLessThan(60);
    expect(Math.abs(heard.centsFrom(midi, now - 300, now - 60)), name).toBeLessThan(40);
  };
  await play("A4", 69);
  await page.waitForTimeout(600);

  await button(page, "Play").click();
  const clicked = Date.now();
  // The song has nothing to play from 1.1 to 4 seconds.
  await songPast(page, 1.7, 7);
  await play("A5", 81);
  await songPast(page, 4.6, 7);
  const heard = await sound.heard();
  // The song goes on as if nothing had happened.
  const first = heard.onset(clicked + 100, clicked + 1400);
  const second = heard.onset(first + 2900, first + 3600);
  expect(Math.abs(second - first - 3200)).toBeLessThan(20);
  expect(Math.abs(heard.centsFrom(52, second + 50, second + 230)), "E3").toBeLessThan(40);
});

test("When I go back to the songs, the list is up to date at once", async ({ page, armonic }) => {
  // When this page was opened, the list was still empty.
  await openSong(page, armonic, "There all along", { notes: tune("C4", [1]), seconds: 2 });
  await look(page);
  await page.evaluate(() => {
    const check = () => {
      if (document.body.textContent.includes("No songs yet")) {
        Object.assign(window, { wasOutdated: true });
      }
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole("link", { name: "Songs" }).click();
  await expect(song(page, "There all along")).toContainText("Done");
  await look(page);
  expect(await page.evaluate(() => "wasOutdated" in window)).toBe(false);
});

test.describe("when a song's notes aren't there", () => {
  test.use({ expectedProblems: [/status of 503/] });

  test("If I open a song whose notes aren't there, I see why", async ({ page, armonic }) => {
    await addFinishedSong(page, armonic, "Out of reach", { notes: tune("C4", [1]), seconds: 2 });
    await caption(page, "The folder with the audio files can't be reached");
    await armonic.run(`mv ${DRIVE} /mnt/gone && install --directory --owner node ${DRIVE}`);
    await song(page, "Out of reach").getByRole("link", { name: "Open" }).click();
    await expect(page.getByText("may be out of reach")).toBeVisible();
    await look(page);
    await armonic.run(`rm -r ${DRIVE} && mv /mnt/gone ${DRIVE}`);
    await page.getByRole("link", { name: "Go to the songs" }).click();
    await song(page, "Out of reach").getByRole("link", { name: "Open" }).click();
    await expect(button(page, "Play")).toBeEnabled();
    const address = page.url();

    await caption(page, "A song that isn't finished yet, and one that doesn't exist");
    await openSongs(page);
    await addSong(page, prelude("mp3"));
    await expect(song(page, "Prelude (MP3)")).toContainText("Waiting");
    await expect(song(page, "Prelude (MP3)").getByRole("link", { name: "Open" })).toHaveCount(0);
    const unfinished = await armonic.run(
      `cd ${DRIVE}/armonic/stems && basename "$(dirname */original.mp3)"`,
    );
    await page.goto(address.replace(/[^/]+$/, unfinished));
    await expect(page.getByText("Its notes aren't written down yet")).toBeVisible();
    await look(page);
    await page.goto(address.replace(/[^/]+$/, "000000000000"));
    await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
    await look(page);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test("On a phone, I can read the title of a finished song and use all its buttons", async ({
    page,
    armonic,
  }) => {
    const title = "A song with a longer title";
    await addFinishedSong(page, armonic, title, { notes: tune("C4", [1]), seconds: 2 });
    const text = song(page, title).getByText(title, { exact: true });
    const cutOff = await text.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth);
    expect(cutOff).toBe(0);
    await look(page);
    // Every button is completely on the screen, and nothing lies on top of anything else.
    const boxes = [await text.boundingBox()];
    for (const part of await song(page, title).locator("a, button").all()) {
      await expect(part).toBeInViewport({ ratio: 1 });
      boxes.push(await part.boundingBox());
    }
    expect(boxes).toHaveLength(6);
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const apart = a && b && (a.x + a.width <= b.x || a.y + a.height <= b.y);
        expect(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(true);
      }
    }
    await song(page, title).getByRole("link", { name: "Open" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await look(page);
  });
});
