import { mkdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import type { Heard } from "./sound";

export const FILMING = Boolean(process.env.FILM);
const FOLDER = "videos/scenes";
const TITLE_CARD = 3500;
/** How many times faster a long wait passes. */
const SPEED = 10;
let waits: { from: number; to: number }[] = [];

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
 * Films a test with its sound: a title card with the test's title, then the test itself.
 * `pnpm film` turns the scenes into the videos shown on a PR.
 */
export async function filmTest(
  page: Page,
  sound: { heard(): Promise<Heard> },
  testInfo: TestInfo,
  runTest: () => Promise<void>,
) {
  await mkdir(FOLDER, { recursive: true });
  testInfo.setTimeout(testInfo.timeout + 60_000);
  // The scenes follow each other in this order.
  const place = `${basename(testInfo.file)}-${String(testInfo.line).padStart(4, "0")}`;
  const scene = `${FOLDER}/${place}`;
  let firstFrame = 0;
  waits = [];
  await page.screencast.start({
    path: `${scene}.webm`,
    // A smaller window gets enlarged later, which makes its text larger in the film.
    size: page.viewportSize() ?? { width: 1280, height: 720 },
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
  await page.waitForTimeout(700);
  const heard = await everything();
  await page.screencast.stop();
  await writeFile(`${scene}.wav`, heard.toWav());
  const about = {
    title: testInfo.title,
    // Browsers prepare their sound ahead. In the film, it comes when someone would have heard it.
    soundStartsAfter: heard.startedAt + heard.latency - firstFrame,
    faster: {
      speed: SPEED,
      waits: waits.map(({ from, to }) => ({ from: from - firstFrame, to: to - firstFrame })),
    },
  };
  await writeFile(`${scene}.json`, JSON.stringify(about));
}
