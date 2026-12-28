import { readFileSync } from "node:fs";
import { keyName } from "../../src/piano/keys";
import { expect, test } from "./armonic";
import { look } from "./film";
import { readMidi } from "./midi";
import {
  BOTH_WAYS,
  boxOf,
  expectToFit,
  middleOf,
  notes,
  SIDEWAYS,
  UPRIGHT,
  whiteKeys,
} from "./phone-page";
import { key } from "./piano-page";
import { button, openSong, place, songPast, watch } from "./study-page";

const KNOWN = { ...readMidi(readFileSync("tests/songs/known.mid")), seconds: 10 };
const recorded = (name: string) => readFileSync(`tests/songs/known-${name}.flac`);
const MIX = { ...KNOWN, recording: { backing: recorded("backing"), piano: recorded("piano") } };

// GitHub runs it on Linux. On Windows, no song would even open.
test.skip(process.platform === "win32", "Playwright's WebKit for Windows can't play any sound");
test.use({ filmSize: BOTH_WAYS });

test("Every PR also opens Armonic at the size of a phone in WebKit, the engine of Safari", async ({
  page,
  armonic,
  sound,
}) => {
  await openSong(page, armonic, "In Safari's engine", MIX);
  await expectToFit(page);
  expect((await whiteKeys(page)).count).toBeLessThan(52);
  await look(page);

  // The notes fall onto their keys, and there's something to hear.
  const read = await watch(page);
  await button(page, "Play").tap();
  await songPast(page, 4, KNOWN.seconds);
  const played = Date.now();
  await button(page, "Volumes").tap();
  const volumes = page.getByRole("dialog", { name: "Volumes" });
  await expect(volumes).toBeInViewport({ ratio: 1 });
  await look(page);
  const { x, y } = await boxOf(notes(page));
  await page.touchscreen.tap(x + 20, y + 20);
  await expect(volumes).toHaveCount(0);
  await expect(button(page, "Pause")).toBeVisible();
  await button(page, "Pause").tap();
  const [seen, heard] = [await read(), await sound.heard()];
  const paused = await place(page, KNOWN.seconds);
  expect(paused).toBeGreaterThan(4);
  // Only the ones that come once, because the others could be mixed up.
  const early = KNOWN.notes.filter(({ start }) => start < 9);
  const once = early.filter((note) => early.filter((one) => one.key === note.key).length === 1);
  const fallen = once.filter(({ start }) => start < 3.5).map((note) => keyName(note.key));
  expect(fallen.length).toBeGreaterThan(2);
  for (const name of fallen) {
    const { x: middle } = await middleOf(key(page, name));
    expect(Math.abs(seen.arrival(name).middle - middle), `${name} and its key`).toBeLessThan(1.5);
  }
  expect(heard.level(played - 2000, played), "the sound of the song").toBeGreaterThan(-40);

  await page.setViewportSize(UPRIGHT);
  await expectToFit(page);
  await look(page);
  await page.setViewportSize(SIDEWAYS);
  await page.getByRole("link", { name: "Songs" }).tap();
  await expect(page.getByRole("heading", { name: "Songs" })).toBeVisible();
  await look(page);
});
