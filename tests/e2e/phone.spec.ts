import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { KEYS } from "../../src/piano/keys";
import { type Armonic, expect, test } from "./armonic";
import { caption, cut, look } from "./film";
import { type Point, touchScreen } from "./fingers";
import { silentFlac } from "./flac";
import { standInLaptop } from "./laptop";
import { type Note, readMidi, tune } from "./midi";
import { key } from "./piano-page";
import { addSong, openSongs, pickFile, prelude, silence, song, songs, upload } from "./songs-page";
import type { Heard } from "./sound";
import { expectNoGap, withTone } from "./steady-tone";
import {
  button,
  falling,
  keyboard,
  openSong,
  place,
  slider,
  songPast,
  soundName,
  speed,
  strip,
  watch,
} from "./study-page";

/** What Safari leaves of the screen of an iPhone 13 Pro, and of the smaller iPhone 13 mini. */
const SIDEWAYS = { width: 750, height: 342 };
const SMALLER_SIDEWAYS = { width: 712, height: 327 };
const UPRIGHT = { width: 390, height: 664 };
const SMALLER_UPRIGHT = { width: 375, height: 629 };
/** Apple's standard size for everything that a finger has to hit, in pixels. */
const FINGER = 44;

test.use({ viewport: SIDEWAYS, isMobile: true, hasTouch: true });

const KNOWN = { ...readMidi(readFileSync("tests/songs/known.mid")), seconds: 10 };
const recorded = (name: string) => readFileSync(`tests/songs/known-${name}.flac`);
const MIX = { ...KNOWN, recording: { backing: recorded("backing"), piano: recorded("piano") } };

type Melody = { notes: Note[]; seconds: number };

const notes = (page: Page) => page.getByTestId("notes");
/** Everything in the study view that has to be there, apart from the keys. */
const BUTTONS = [
  ...["Download", "Stop", "Back five seconds", "Play", "Speed", "Passage begins here"],
  ...["Passage ends here", "Repeat the passage", "Volumes"],
];

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("It isn't on the screen");
  }
  return box;
}
async function middleOf(target: Locator): Promise<Point> {
  const { x, y, width, height } = await boxOf(target);
  return { x: x + width / 2, y: y + height / 2 };
}

/**
 * Opens a song with a tone that never stops, and waits until half a minute of it is there. Then a
 * slow server can't be the reason for a gap.
 */
async function openWithTone(page: Page, armonic: Armonic, title: string, about: Melody) {
  const loaded = page.waitForResponse(/\/api\/songs\/\w+\/piano\/9$/);
  const recording = { original: withTone([], about.seconds) };
  await openSong(page, armonic, title, { ...about, recording });
  await loaded;
}

/** Everything is on the screen, completely, and there's nothing to scroll. */
async function expectToFit(page: Page) {
  const more = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    return [scrollWidth - innerWidth, scrollHeight - innerHeight];
  });
  expect(more, "pixels to scroll").toEqual([0, 0]);
  const parts = [
    page.getByRole("link", { name: "Songs" }),
    ...BUTTONS.map((name) => button(page, name)),
    ...[strip(page), notes(page), keyboard(page)],
  ];
  for (const part of parts) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
}

/** The first and the last white key that's completely on the screen, and how many there are. */
async function whiteKeys(page: Page) {
  const visible = await keyboard(page)
    .locator(".white-key")
    .evaluateAll((all) =>
      all
        .filter((one) => {
          const { left, right } = one.getBoundingClientRect();
          return left > -1 && right < innerWidth + 1;
        })
        .map((one) => one.ariaLabel),
    );
  return { from: visible[0], to: visible.at(-1), count: visible.length };
}

test("When I hold my phone sideways, the whole study view fits on it without scrolling: the buttons, the strip, the falling notes and the keyboard. The notes get about half of the height", async ({
  page,
  armonic,
}) => {
  await openSong(page, armonic, "On the music stand", MIX);
  for (const size of [SMALLER_SIDEWAYS, SIDEWAYS]) {
    await page.setViewportSize(size);
    await expectToFit(page);
    const share = (await boxOf(notes(page))).height / size.height;
    expect(share, "the notes' share of the height").toBeGreaterThan(0.45);
  }
  await look(page);
  await button(page, "Play").tap();
  await songPast(page, 5, KNOWN.seconds);
  await expect(button(page, "Pause")).toBeInViewport({ ratio: 1 });
});

test("The volumes and the speed open with a tap. They lie over the falling notes, and the song goes on, so I hear every change at once", async ({
  page,
  armonic,
  sound,
}) => {
  const seconds = 40;
  const melody = tune("C4 E4 G4", [1, 20, 38]);
  await openWithTone(page, armonic, "Louder, please", { notes: melody, seconds });
  const screen = await touchScreen(page);
  await button(page, "Play").tap();
  await songPast(page, 1, seconds);
  const played = Date.now();

  const panel = (name: string) => page.getByRole("dialog", { name });
  /** Opens sliders, and checks that they're over the notes and leave the buttons alone. */
  const open = async (name: string) => {
    await button(page, name).tap();
    await expect(panel(name)).toBeInViewport({ ratio: 1 });
    await expect(panel(name)).toHaveCSS("opacity", "1");
    const [box, under] = [await boxOf(panel(name)), await boxOf(notes(page))];
    expect(box.y).toBeGreaterThan(under.y - 5);
    expect(box.y + box.height).toBeLessThan(under.y + under.height + 5);
    await look(page);
  };
  const drag = async (target: Locator, to: number) => {
    const { x, y, width, height } = await boxOf(target);
    const [min = 0, max = 1, value = 0] = await target.evaluate((input: HTMLInputElement) =>
      [input.min, input.max, input.value].map(Number),
    );
    const at = (value: number) => {
      const share = (value - min) / (max - min);
      return { x: x + 13 + share * (width - 26), y: y + height / 2 };
    };
    await screen.press(0, at(value));
    await screen.slide({ 0: at(to) });
    await screen.lift(0);
  };
  /** A tap next to the sliders closes them, and nothing else happens. */
  const close = async (name: string) => {
    const { x, y } = await boxOf(notes(page));
    await screen.tap({ x: x + 20, y: y + 20 });
    await expect(panel(name)).toHaveCount(0);
    await expect(button(page, "Pause")).toBeVisible();
  };

  await open("Volumes");
  const before = Date.now();
  await drag(slider(page, "Original"), 20);
  const after = Date.now();
  await page.waitForTimeout(700);
  await soundName(page, "Original").tap();
  const silent = Date.now();
  await page.waitForTimeout(700);
  await soundName(page, "Original").tap();
  await look(page);
  await close("Volumes");
  const [closed, from] = [Date.now(), await place(page, seconds)];

  await open("Speed");
  await drag(speed(page), 200);
  await expect(button(page, "Speed 200%")).toBeVisible();
  const [faster, begin] = [Date.now(), await place(page, seconds)];
  await page.waitForTimeout(2000);
  const pace = ((await place(page, seconds)) - begin) / ((Date.now() - faster) / 1000);
  expect(pace).toBeGreaterThan(1.7);
  expect(begin).toBeGreaterThan(from);
  await close("Speed");
  await cut(page);

  const heard = (await sound.heard()).unbroken(played);
  // Opening and closing them doesn't disturb the music.
  expectNoGap(heard, played, before - 100);
  const level = (at: number) => heard.high().level(at + 200, at + 600);
  expect(level(after) - level(played), "softer").toBeLessThan(-6);
  expect(level(silent) - level(played), "off").toBeLessThan(-40);
  expect(level(closed) - level(after), "on again").toBeCloseTo(0, 0);
});

test("The keyboard only shows the part that the song uses, so that its keys are as wide as possible", async ({
  page,
  armonic,
}) => {
  const names = "E2 C3 G3 C4 F♯4 G4 C5 E5 A5".split(" ");
  const starts = names.map((_, i) => 1 + i * 0.6);
  const melody = tune(names.join(" "), starts, 0.4);
  await openSong(page, armonic, "From E2 to A5", { notes: melody, seconds: 8 });
  expect(await whiteKeys(page)).toEqual({ from: "E2", to: "A5", count: 25 });
  expect((await boxOf(key(page, "C4"))).width).toBeCloseTo(SIDEWAYS.width / 25, 0);
  await look(page);
  // Every note still falls onto its own key.
  const read = await watch(page);
  await button(page, "Play").tap();
  await songPast(page, 6.4, 8);
  const seen = await read();
  for (const name of names) {
    const { x } = await middleOf(key(page, name));
    expect(Math.abs(seen.arrival(name).middle - x), `${name} and its key`).toBeLessThan(1.5);
    expect(seen.lights(name).map(({ light }) => light)).toContain("held");
  }

  await openSong(page, armonic, "All of them", { notes: tune("A0 C8", [1, 2]), seconds: 4 });
  expect(await whiteKeys(page)).toEqual({ from: "A0", to: "C8", count: 52 });
  await look(page);
});

test("With two fingers, I can make the keys wider or narrower, and move them sideways", async ({
  page,
  armonic,
}) => {
  const seconds = 60;
  // The fingers aren't in the middle of the screen, and one note is there all the time.
  const melody = [...tune("C4", [1], 57), ...tune("C3 A6", [2, 4])];
  await openSong(page, armonic, "Closer", { notes: melody, seconds });
  const screen = await touchScreen(page);
  await button(page, "Play").tap();
  await songPast(page, 0.5, seconds);
  const { y } = await middleOf(notes(page));
  const across = async (name: string) => (await middleOf(key(page, name))).x;
  /** Puts a finger on the notes above each of these keys. */
  const take = async (left: string, right: string) => {
    await screen.press(1, { x: await across(left), y });
    await screen.press(2, { x: await across(right), y });
  };
  /** The fingers go somewhere, and their keys have to stay under them. */
  const pull = async (left: string, one: number, right: string, other: number) => {
    await screen.slide({ 1: { x: one, y }, 2: { x: other, y } }, 20);
    expect(await across(left), left).toBeCloseTo(one, 0);
    expect(await across(right), right).toBeCloseTo(other, 0);
    await look(page);
  };
  const letGo = async () => {
    await screen.lift(1);
    await screen.lift(2);
  };

  await take("C4", "C5");
  await pull("C4", 200, "C5", 560);
  await pull("C4", 60, "C5", 420);
  await pull("C4", 360, "C5", 560);
  // When they come very close, the whole keyboard is there, and it can't get any narrower.
  await screen.slide({ 1: { x: 350, y }, 2: { x: 390, y } }, 20);
  expect(await whiteKeys(page)).toEqual({ from: "A0", to: "C8", count: 52 });
  await letGo();
  await look(page);
  // And from there somewhere else.
  await take("C5", "C6");
  await pull("C5", 250, "C6", 450);
  await letGo();
  // The notes have moved with the keys, and all that didn't pause the song.
  const [note, own] = [await middleOf(falling(page, "C4")), await middleOf(key(page, "C4"))];
  expect(note.x).toBeCloseTo(own.x, 0);
  await expect(button(page, "Pause")).toBeVisible();
  const now = await place(page, seconds);
  await songPast(page, now + 0.5, seconds);
});

/** How loud the tone of a key is, in decibels, whatever else can be heard. */
function toneOf(heard: Heard, name: string, from: number, to: number) {
  const midi = KEYS.find((one) => one.name === name)?.midi ?? 0;
  const wave = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / heard.rate;
  const part = heard.mono(from, to);
  let [re, im] = [0, 0];
  for (const [i, value] of part.entries()) {
    const share = value * (1 - Math.cos((2 * Math.PI * i) / part.length));
    re += share * Math.cos(wave * i);
    im += share * Math.sin(wave * i);
  }
  return 20 * Math.log10(Math.hypot(re, im) / part.length + 1e-9);
}

test("I can play chords with several fingers", async ({ page, armonic, sound }) => {
  // Low strings ring for longer, so they're still there after a while.
  const melody = tune("C3 C4", [1, 2]);
  await openSong(page, armonic, "My own chords", { notes: melody, seconds: 4 });
  const screen = await touchScreen(page);
  const chord = ["C3", "E3", "G3"];
  const [others, pressed] = [["D3", "F3", "A3"], Date.now()];
  for (const [finger, name] of chord.entries()) {
    const { x, y, width, height } = await boxOf(key(page, name));
    await screen.press(finger, { x: x + width / 2, y: y + height * 0.9 });
  }
  for (const name of chord) {
    await expect(key(page, name)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(page.getByTestId("note-name")).toHaveText(chord);
  const all = Date.now();
  await page.waitForTimeout(700);
  // One finger goes up, and the other two notes ring on.
  await screen.lift(1);
  await expect(key(page, "E3")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("note-name")).toHaveText(["C3", "G3"]);
  const two = Date.now();
  await page.waitForTimeout(1100);
  await cut(page);
  const heard = await sound.heard();
  await screen.lift(0);
  await screen.lift(2);
  await expect(page.getByTestId("note-name")).toHaveCount(0);

  expect(all - pressed).toBeLessThan(5000);
  const during = (name: string) => toneOf(heard, name, all + 50, all + 650);
  const later = (name: string) => toneOf(heard, name, two + 450, two + 1050);
  const loudestOther = Math.max(...others.map(during));
  for (const name of chord) {
    expect(during(name) - loudestOther, `${name} in the chord`).toBeGreaterThan(15);
  }
  expect(later("E3") - during("E3"), "E3 after its finger is gone").toBeLessThan(-30);
  for (const name of ["C3", "G3"]) {
    expect(later(name) - during(name), `${name} rings on`).toBeGreaterThan(-15);
  }
});

test("A tap on the falling notes pauses the song, and another one goes on. When I leave my finger on a note, I see its name", async ({
  page,
  armonic,
}) => {
  const seconds = 20;
  const melody = tune("C4 F♯4", [2, 4.4], 1);
  await openSong(page, armonic, "Wait a moment", { notes: melody, seconds });
  const screen = await touchScreen(page);
  const { x, y, width, height } = await boxOf(notes(page));
  const empty = { x: x + width * 0.9, y: y + height * 0.3 };
  await screen.tap(empty);
  await expect(button(page, "Pause")).toBeVisible();
  await songPast(page, 0.8, seconds);
  await screen.tap(empty);
  await expect(button(page, "Play")).toBeVisible();
  const paused = await place(page, seconds);
  await look(page);
  expect(await place(page, seconds)).toBe(paused);

  await caption(page, "Now a finger rests on a note");
  const note = await middleOf(falling(page, "F♯4"));
  await screen.press(0, note);
  const name = page.getByTestId("pointed-note");
  await expect(name).toHaveText("F♯4");
  // The finger doesn't hide it.
  expect((await boxOf(name)).y).toBeLessThan(note.y - 40);
  await look(page);
  await screen.lift(0);
  await expect(name).toHaveCount(0);
  // That wasn't a tap, so nothing plays.
  await expect(button(page, "Play")).toBeVisible();
  expect(await place(page, seconds)).toBe(paused);

  await screen.tap(empty);
  await expect(button(page, "Pause")).toBeVisible();
  await songPast(page, paused + 0.5, seconds);
});

test.describe("upright", () => {
  test.use({ viewport: UPRIGHT });

  test("When I hold my phone upright, the study view fits on it too, with everything in it", async ({
    page,
    armonic,
    sound,
  }) => {
    const seconds = 30;
    const melody = tune("C3 E3 G3 C4 E4 G4 C5 E5", [1, 3, 5, 7, 9, 11, 13, 15], 1);
    await openWithTone(page, armonic, "Either way", { notes: melody, seconds });
    for (const size of [SMALLER_UPRIGHT, UPRIGHT]) {
      await page.setViewportSize(size);
      await expectToFit(page);
    }
    await look(page);
    await button(page, "Play").tap();
    await songPast(page, 1, seconds);
    const played = Date.now();

    await caption(page, "I turn the phone while the song plays");
    await page.setViewportSize(SIDEWAYS);
    await expect.poll(async () => (await boxOf(notes(page))).height).toBeLessThan(200);
    await look(page);
    await page.setViewportSize(UPRIGHT);
    await expect.poll(async () => (await boxOf(notes(page))).height).toBeGreaterThan(200);
    await expect(button(page, "Pause")).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(1000);
    const over = Date.now();
    await cut(page);
    expectNoGap((await sound.heard()).unbroken(played), played, over);
  });

  test("The list of songs has the whole screen, without a piano whose keys are too narrow to play", async ({
    page,
  }) => {
    const sounds: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/piano/")) {
        sounds.push(request.url());
      }
    });
    await openSongs(page);
    for (let i = 1; i <= 12; i++) {
      const answer = await upload(page, `Song ${i}.wav`, silence("", 1).buffer);
      expect(answer.status()).toBe(201);
    }
    await page.reload();
    await expect(songs(page)).toHaveCount(12);
    for (const size of [UPRIGHT, SIDEWAYS]) {
      await page.setViewportSize(size);
      await expect(keyboard(page)).toHaveCount(0);
      const { y, height } = await boxOf(page.getByRole("region", { name: "Songs" }));
      expect(y + height, "the lower edge of the list").toBeCloseTo(size.height, 0);
      const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(wider).toBe(0);
      await look(page);
      await songs(page).last().scrollIntoViewIfNeeded();
      await expect(songs(page).last()).toBeInViewport({ ratio: 1 });
      await look(page);
    }
    // The sounds of the piano would need a lot of memory, and nobody could play it here.
    expect(sounds).toEqual([]);
  });

  test("Every button and every slider is large enough for a finger. Nothing is cut off, and nothing lies under the notch", async ({
    page,
    armonic,
  }) => {
    test.setTimeout(120_000);
    const laptop = standInLaptop(armonic.url);
    await openSongs(page);
    // Safari itself keeps a page away from the notch, unless the page asks for the whole screen.
    const viewport = page.locator("meta[name=viewport]");
    await expect(viewport).not.toHaveAttribute("content", /viewport-fit=cover/);

    await pickFile(page, {
      name: "notes.mp3",
      mimeType: "audio/mpeg",
      buffer: Buffer.from("Milk"),
    });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("can't be added");
    await expectLargeEnough(page, dialog);
    await dialog.getByRole("button", { name: "Close" }).tap();
    await expect(dialog).toHaveCount(0);
    await pickFile(page, silence("A name that hardly fits on the screen of a phone.wav", 8));
    await expect(dialog).toContainText("What's on this recording?");
    await expectLargeEnough(page, dialog);
    await look(page);
    await dialog.getByRole("button", { name: "Solo piano" }).tap();
    await laptop.takeStep();
    await laptop.fail("The laptop ran out of memory");
    await expect(song(page, "A name that")).toContainText("Failed");
    await addSong(page, prelude("ogg"), "A mix");
    await laptop.takeStep();
    const recording = readFileSync(prelude("flac"));
    await laptop.finishStep({ "backing.flac": recording, "piano.flac": recording });
    await laptop.takeStep();
    await laptop.finishStep({ "piano.mid": readFileSync("tests/songs/prelude.mid") });
    const finished = song(page, "Prelude (OGG)");
    await expect(finished).toContainText("Done");
    await expect(dialog).toHaveCount(0);
    await finished.getByRole("button", { name: "Listen" }).tap();
    await bothWays(page, () => expectLargeEnough(page, page.getByRole("main")));

    for (const name of ["Rename", "Delete"]) {
      await finished.getByRole("button", { name }).tap();
      const question = page.locator("[role=dialog], [role=alertdialog]");
      await bothWays(page, () => expectLargeEnough(page, question));
      await question.getByRole("button", { name: "Cancel" }).tap();
      await expect(question).toHaveCount(0);
    }
    await finished.getByRole("button", { name: "Download" }).tap();
    await bothWays(page, () => expectLargeEnough(page, page.getByRole("menu")));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    await finished.getByRole("link", { name: "Open" }).tap();
    await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
    await bothWays(page, () => expectLargeEnough(page, page.getByRole("main")));
    for (const name of ["Volumes", "Speed"]) {
      await button(page, name).tap();
      await bothWays(page, () => expectLargeEnough(page, dialog));
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await bothWays(page, () => expectLargeEnough(page, page.getByRole("main")));
  });
});

/** Looks at something with the phone upright and sideways. */
async function bothWays(page: Page, check: () => Promise<void>) {
  for (const size of [SMALLER_UPRIGHT, SMALLER_SIDEWAYS, SIDEWAYS, UPRIGHT]) {
    await page.setViewportSize(size);
    // After that, the page draws itself again, and then moves what lies on top of it.
    await page.evaluate(
      () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
    );
    await check();
  }
  await look(page);
}

/**
 * Checks everything that can be tapped in there. The keys of the piano don't count, because M3 and
 * M4 are about them. What's further down in a list that scrolls doesn't have to be visible yet.
 */
async function expectLargeEnough(page: Page, inside: Locator) {
  await expect(inside).toHaveCSS("opacity", "1");
  const found = await inside.evaluate((area) => {
    const all = area.querySelectorAll("button, a, input, audio, [role=slider], [role=menuitem]");
    return [...all].flatMap((one) => {
      const { x, y, width, height } = one.getBoundingClientRect();
      const name = one.ariaLabel || one.textContent?.trim() || one.tagName;
      const counts = one.checkVisibility() && !one.closest("[aria-label=Piano]");
      return counts ? [{ name, x, y, width, height }] : [];
    });
  });
  const { width: screen } = page.viewportSize() ?? { width: 0 };
  expect(found.length).toBeGreaterThan(0);
  for (const [i, one] of found.entries()) {
    const what = `${one.name} at ${screen} pixels: ${JSON.stringify(one)}`;
    expect(Math.min(one.width, one.height), what).toBeGreaterThan(FINGER - 0.5);
    expect(one.x, what).toBeGreaterThan(-0.5);
    expect(one.x + one.width, what).toBeLessThan(screen + 0.5);
    for (const other of found.slice(i + 1)) {
      const [across, down] = [
        Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x),
        Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y),
      ];
      expect(Math.min(across, down), `${what} and ${other.name}`).toBeLessThan(1);
    }
  }
}

test("A song without notes shows the whole keyboard", async ({ page, armonic }) => {
  const recording = { original: silentFlac(3) };
  await openSong(page, armonic, "Nothing at all", { notes: [], seconds: 3, recording });
  expect(await whiteKeys(page)).toEqual({ from: "A0", to: "C8", count: 52 });
});
