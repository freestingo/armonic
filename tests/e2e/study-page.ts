import { expect, type Locator, type Page } from "@playwright/test";
import type { Armonic } from "./armonic";
import { silentFlac } from "./flac";
import { standInLaptop } from "./laptop";
import { type Music, type Note, writeMidi } from "./midi";
import { addSong, openSongs, silence, song } from "./songs-page";

/** Not the slider for the "MIDI piano", which is a group with a name too. */
export const keyboard = (page: Page) => page.getByRole("group", { name: "Piano", exact: true });
export const strip = (page: Page) => page.getByRole("slider", { name: "Place in the song" });
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const time = (page: Page) => page.getByRole("timer");
/** Every falling note says which key it belongs to. */
export const falling = (page: Page, name: string) => page.locator(`[data-note="${name}"]`);

const volumes = (page: Page) => page.getByRole("group", { name: "Volume" });
export const sliders = (page: Page) => volumes(page).getByRole("slider");
export const slider = (page: Page, name: string) => volumes(page).getByRole("slider", { name });
/** The name of a sound, which turns it off or on. */
export const soundName = (page: Page, name: string) =>
  volumes(page).getByRole("button", { name, exact: true });

export const speed = (page: Page) => page.getByRole("slider", { name: "Speed" });

/** Drags the volume of a sound to a place on its slider, from 0, its left end, to 1. */
export const setVolume = (page: Page, name: string, share: number) =>
  drag(page, slider(page, name), share);

/** Drags the speed to this many percent. */
export async function setSpeed(page: Page, percent: number) {
  await drag(page, speed(page), (percent - 25) / (200 - 25));
  await expect(speed(page)).toHaveValue(String(percent));
}

/** Drags the handle of a slider to a place on its line, from 0, its left end, to 1. */
export async function drag(page: Page, target: Locator, share: number) {
  const { now, at } = await handleOf(target);
  await page.mouse.move(now.x, now.y);
  await page.mouse.down();
  const { x, y } = at(share);
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
}

/** Where the handle of a slider is now, and where it is at another share of the line. */
export async function handleOf(target: Locator) {
  // The handle has an invisible input in it, which is what screen readers and tests find.
  const line = await target.locator("xpath=ancestor::*[@data-slot='slider']").boundingBox();
  const handle = await target.boundingBox();
  if (!line || !handle) {
    throw new Error("The slider isn't on the screen");
  }
  // It stays within the line, also at both ends.
  const at = (share: number) => ({
    x: line.x + handle.width / 2 + share * (line.width - handle.width),
    y: line.y + line.height / 2,
  });
  return { now: { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, at };
}

/** Where a slider stands, from 0 to 100. */
export const volumeOf = async (page: Page, name: string) =>
  Number(await slider(page, name).inputValue());

type Song = {
  notes: Note[];
  pedal?: Music["pedal"];
  seconds: number;
  /** What there is to hear: two parts for a mix, or one for solo piano. Without it, it's silent. */
  recording?: { backing: Buffer; piano: Buffer } | { original: Buffer };
};

/** Adds a song to the list, and lets the laptop's stand-in hand in its results. */
export async function addFinishedSong(
  page: Page,
  armonic: Armonic,
  title: string,
  { notes, pedal = [], seconds, recording = { original: silentFlac(seconds) } }: Song,
) {
  const laptop = standInLaptop(armonic.url);
  const midi = { "piano.mid": writeMidi({ notes, pedal }) };
  await openSongs(page);
  const isMix = "backing" in recording;
  await addSong(page, silence(`${title}.wav`, seconds), isMix ? "A mix" : "Solo piano");
  await laptop.takeStep();
  if (isMix) {
    const { backing, piano } = recording;
    await laptop.finishStep({ "backing.flac": backing, "piano.flac": piano });
    await laptop.takeStep();
    await laptop.finishStep(midi);
  } else {
    await laptop.finishStep({ "piano.flac": recording.original, ...midi });
  }
  await expect(song(page, title)).toContainText("Done");
}

/** Adds a finished song, and opens it from the list. */
export async function openSong(page: Page, armonic: Armonic, title: string, about: Song) {
  await addFinishedSong(page, armonic, title, about);
  await song(page, title).getByRole("link", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
}

/** The place in the song in seconds, as the line on the strip shows it. */
export async function place(page: Page, seconds: number): Promise<number> {
  const [whole, line] = [
    await strip(page).boundingBox(),
    await strip(page).getByTestId("now").boundingBox(),
  ];
  if (!whole || !line) {
    throw new Error("The strip isn't on the screen");
  }
  return ((line.x - whole.x) / whole.width) * seconds;
}

/** Waits until the song has got further than this. */
export const songPast = (page: Page, at: number, seconds: number) =>
  expect.poll(() => place(page, seconds), { intervals: [30], timeout: 15_000 }).toBeGreaterThan(at);

/** Clicks on a place on the strip, from 0, its left end, to 1. */
export async function jumpTo(page: Page, share: number) {
  await pointAt(page, share);
  await page.mouse.down();
  await page.mouse.up();
}

/** Moves the mouse to a place on the strip, from 0, its left end, to 1. */
export async function pointAt(page: Page, share: number) {
  const { x, y } = await pointIn(strip(page), share);
  await page.mouse.move(x, y, { steps: 5 });
}

export type Picture = {
  /** The time of this picture, like `Date.now()`. */
  at: number;
  /** How far the lower edge of each note is above the keys, and where its middle is. */
  notes: Record<string, { above: number; middle: number }>;
  lights: Record<string, string>;
  pedal: boolean;
  /** The place in the song, from 0 to 1. */
  place: number;
};

/** Looks at every picture that the browser draws, and writes down where the notes are. */
export async function watch(page: Page) {
  await page.evaluate(() => {
    const pictures: Picture[] = [];
    const keys = document.querySelector("[aria-label=Piano]") as HTMLElement;
    const pedal = [...document.querySelectorAll("p")].find((p) => p.textContent === "Pedal");
    const strip = document.querySelector("[role=slider]") as HTMLElement;
    const line = strip.querySelector("[data-testid=now]") as HTMLElement;
    const look = () => {
      const edge = keys.getBoundingClientRect().top;
      const notes = [...document.querySelectorAll<HTMLElement>("[data-note]")].map((note) => {
        const box = note.getBoundingClientRect();
        return [
          note.dataset.note,
          { above: edge - box.bottom, middle: box.left + box.width / 2 },
        ] as const;
      });
      const lit = [...keys.querySelectorAll<HTMLElement>("[data-light]")];
      const whole = strip.getBoundingClientRect();
      pictures.push({
        at: performance.timeOrigin + performance.now(),
        notes: Object.fromEntries(notes),
        lights: Object.fromEntries(lit.map((key) => [key.ariaLabel, key.dataset.light])),
        pedal: pedal?.dataset.down !== undefined,
        place: (line.getBoundingClientRect().left - whole.left) / whole.width,
      });
      requestAnimationFrame(look);
    };
    look();
    Object.assign(window, { pictures });
  });
  return async () => {
    const pictures = await page.evaluate(
      () => (window as unknown as { pictures: Picture[] }).pictures,
    );
    return new Seen(pictures);
  };
}

/** Everything that could be seen since `watch`. */
export class Seen {
  readonly pictures: Picture[];

  constructor(pictures: Picture[]) {
    this.pictures = pictures;
  }

  /** When and where a note touched the keys. It was above them before, and only fell. */
  arrival(name: string) {
    const path = this.pictures.flatMap(({ at, notes }) => {
      const note = notes[name];
      return note ? [{ at, ...note }] : [];
    });
    const after = path.findIndex(({ above }) => above <= 0);
    const [last, first] = [path[after - 1], path[after]];
    if (!last || !first) {
      throw new Error(`${name} didn't fall onto the keys`);
    }
    const share = last.above / (last.above - first.above);
    const fall = path.slice(0, after + 1).map(({ above }) => above);
    return {
      at: last.at + (first.at - last.at) * share,
      middle: first.middle,
      onlyFell: fall.every((above, i) => i === 0 || above <= (fall[i - 1] ?? 0)),
      fell: (fall[0] ?? 0) - (fall.at(-1) ?? 0),
    };
  }

  /** How a key was lit, one state after the other. */
  lights(name: string) {
    return this.pictures.flatMap(({ lights }, i) => {
      const light = lights[name];
      return light && this.pictures[i - 1]?.lights[name] !== light ? [light] : [];
    });
  }

  /**
   * Every picture that shows something wrong. `states` says what has to be visible from which second
   * of the song on, and `time` turns the time of a picture into such a second. Within 50 ms of a
   * change, a picture may show what was there before, or what comes next.
   *
   * This judges the pictures, and not when something changes. If a slow computer doesn't draw any
   * at that moment, nobody can see the change either.
   */
  wrong<State>(
    shown: (picture: Picture) => State,
    states: [from: number, state: State][],
    time: (at: number) => number,
  ) {
    const stateAt = (second: number) => states.findLast(([from]) => from <= second)?.[1];
    return this.pictures.flatMap((picture) => {
      const [second, state] = [time(picture.at), shown(picture)];
      const right = [-0.05, 0, 0.05].map((around) => stateAt(second + around));
      return right.includes(state) ? [] : [{ second, state }];
    });
  }

  /**
   * How many seconds the song jumped, whenever it did. Backwards is less than 0. The song also
   * moves on between two pictures, so this is only as exact as the browser is fast.
   */
  jumps(seconds: number) {
    const steps = this.pictures.map(
      ({ place }, i) => (place - (this.pictures[i - 1]?.place ?? place)) * seconds,
    );
    return steps.filter((step) => step < 0 || step > 1);
  }

  /** When the song passed a place, from 0 to 1. In a passage that repeats, that's several times. */
  passed(place: number) {
    return this.pictures.flatMap((now, i) => {
      const before = this.pictures[i - 1];
      if (
        !before ||
        before.place >= place ||
        now.place < place ||
        now.place - before.place > 0.05
      ) {
        return [];
      }
      const share = (place - before.place) / (now.place - before.place);
      return [before.at + (now.at - before.at) * share];
    });
  }
}

export type Colour = [red: number, green: number, blue: number];

/** The colours at some points of the page, taken from a picture of it. */
export async function coloursAt(page: Page, points: { x: number; y: number }[]) {
  const picture = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ({ picture, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const pen = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      pen.drawImage(image, 0, 0);
      const scale = image.width / innerWidth;
      return points.map(({ x, y }) => {
        const [red = 0, green = 0, blue = 0] = pen.getImageData(x * scale, y * scale, 1, 1).data;
        return [red, green, blue] as Colour;
      });
    },
    { picture, points },
  );
}

/** The middle of something on the page, or another point in it: 0 is its left or upper edge. */
export async function pointIn(target: Locator, x = 0.5, y = 0.5) {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("It isn't on the screen");
  }
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

/** How different two colours are: 0 is the same, and 441 is black next to white. */
export const difference = (a: Colour | undefined, b: Colour | undefined) =>
  a && b ? Math.hypot(...a.map((value, i) => value - (b[i] ?? 0))) : Number.NaN;
