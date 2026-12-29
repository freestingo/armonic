import { mkdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import type { Heard } from "./sound";

export const FILMING = Boolean(process.env.FILM);
const FOLDER = "videos/scenes";
const TITLE_CARD = 3500;
/** How many times faster a long wait passes. */
const SPEED = 10;

/** What scripts/film.ts has to know about a scene. All times are in milliseconds. */
export type Scene = {
  title: string;
  /** After the first picture. The same goes for all other times. */
  soundStartsAfter: number;
  endsAfter: number;
  /** The waits that have to pass faster, and how many times faster. */
  faster: { speed: number; waits: { from: number; to: number }[] };
};

let waits: Scene["faster"]["waits"] = [];
/** When the film ended, or 0 if it's still going on. */
let endedAt = 0;

/** Tells the viewer what happens behind the scenes. It does nothing unless the test is filmed. */
export async function caption(page: Page, text: string) {
  if (FILMING) {
    await page.screencast.showChapter(text, { duration: 2500 });
    // The page is blurred behind a caption, so leave some time to look at it afterwards.
    await page.waitForTimeout(1500);
  }
}

/** Gives the viewer time to read the page. It does nothing unless the test is filmed. */
export async function look(page: Page) {
  if (FILMING) {
    await page.waitForTimeout(1800);
  }
}

/** Waits for something that takes long. The film shows it faster, after a caption that says so. */
export async function fastForward(page: Page, text: string, wait: () => Promise<void>) {
  await caption(page, `${text} (${SPEED} times faster here)`);
  const from = Date.now();
  await wait();
  waits.push({ from, to: Date.now() });
}

/**
 * Ends the film. For a test that only calculates from here on: while it fetches what it has seen
 * and heard, the page stands still, which would look like a mistake of the app.
 */
export async function cut(page: Page) {
  if (FILMING && !endedAt) {
    await page.waitForTimeout(700);
    endedAt = Date.now();
    await page.screencast.stop();
  }
}

/**
 * Films a test with its sound: a title card with the test's title, then the test itself.
 * `pnpm film` turns the scenes into the videos shown on a PR.
 */
export async function filmTest(
  page: Page,
  sound: { heard(): Promise<Heard> },
  testInfo: TestInfo,
  runTest: () => Promise<void>,
  size = page.viewportSize() ?? { width: 1280, height: 720 },
) {
  await mkdir(FOLDER, { recursive: true });
  testInfo.setTimeout(testInfo.timeout + 60_000);
  // The scenes follow each other in this order.
  const place = `${basename(testInfo.file)}-${String(testInfo.line).padStart(4, "0")}`;
  const scene = `${FOLDER}/${place}`;
  let firstFrame = 0;
  waits = [];
  endedAt = 0;
  await page.screencast.start({
    path: `${scene}.webm`,
    // A smaller window gets enlarged later, which makes its text larger in the film.
    size,
    fps: 30,
    onFrame: ({ timestamp }) => {
      firstFrame ||= timestamp;
    },
  });
  // Only the pointer. Labels would hold up every action and break the rhythm of the music.
  await page.screencast.showActions({
    cursor: "pointer",
    duration: 1,
    style: { title: "display: none", highlight: "display: none" },
  });
  await page.screencast.showChapter(testInfo.title, { duration: TITLE_CARD });
  // What a page has played is gone as soon as the next one gets loaded, so it's saved before that.
  let before: Heard | undefined;
  const everything = async () => {
    const heard = await sound.heard();
    return before?.followedBy(heard) ?? heard;
  };
  const goto = page.goto.bind(page);
  page.goto = async (...where) => {
    before = page.url() === "about:blank" ? undefined : await everything();
    return goto(...where);
  };
  await runTest();
  await cut(page);
  const heard = await everything();
  await writeFile(`${scene}.wav`, heard.toWav());
  const about: Scene = {
    title: testInfo.title,
    // Browsers prepare their sound ahead. In the film, it comes when someone would have heard it.
    soundStartsAfter: heard.startedAt + heard.latency - firstFrame,
    // The recorder adds another second in which nothing moves.
    endsAfter: endedAt - firstFrame,
    faster: {
      speed: SPEED,
      waits: waits.map(({ from, to }) => ({ from: from - firstFrame, to: to - firstFrame })),
    },
  };
  await writeFile(`${scene}.json`, JSON.stringify(about));
}
