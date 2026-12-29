import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./armonic";
import { caption, FILMING, look } from "./film";
import { readMidi } from "./midi";
import {
  BOTH_WAYS,
  boxOf,
  expectToFit,
  FROM_HOME_CUT_OFF,
  FROM_HOME_SIDEWAYS,
  FROM_HOME_UPRIGHT,
  manifestOf,
  notes,
  SIDEWAYS,
} from "./phone-page";
import { song, songs } from "./songs-page";
import { button, openSong, songPast } from "./study-page";

test.use({
  ...{ viewport: SIDEWAYS, isMobile: true, hasTouch: true },
  filmSize: { width: BOTH_WAYS.width, height: FROM_HOME_UPRIGHT.height },
});

const KNOWN = { ...readMidi(readFileSync("tests/songs/known.mid")), seconds: 10 };
const recorded = (name: string) => readFileSync(`tests/songs/known-${name}.flac`);
const MIX = { ...KNOWN, recording: { backing: recorded("backing"), piano: recorded("piano") } };

/** How large a picture is, and whether something shines through at one of its corners. */
const pictureAt = (page: Page, address: string) =>
  page.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const pen = new OffscreenCanvas(width, height).getContext("2d");
    pen?.drawImage(image, 0, 0);
    const corners = [0, width - 1].flatMap((x) => [0, height - 1].map((y) => [x, y] as const));
    const opacity = corners.map(([x, y]) => pen?.getImageData(x, y, 1, 1).data[3] ?? 0);
    return { size: `${width}x${height}`, isOpaque: opacity.every((value) => value === 255) };
  }, address);

test("I can put Armonic on my home screen, with an icon of its own. It then opens without the browser's bars, which leaves more room for the notes", async ({
  page,
  armonic,
}) => {
  await openSong(page, armonic, "On the music stand", MIX);
  const inSafari = await boxOf(notes(page));
  await look(page);
  await page.getByRole("link", { name: "Songs" }).tap();
  await expect(songs(page)).toHaveCount(1);

  const manifest = await manifestOf(page);
  // The second one is what leaves out the browser's bars.
  expect(manifest).toMatchObject({ name: "Armonic", display: "standalone" });
  // iPhones take this icon, and make its corners round themselves. Whatever is transparent gets black.
  const touchIcon = await page.locator("link[rel=apple-touch-icon]").getAttribute("href");
  expect(await pictureAt(page, touchIcon ?? "")).toEqual({ size: "180x180", isOpaque: true });
  // Other phones choose one of these.
  const pictures = manifest.icons.filter(({ type }) => type === "image/png");
  expect(pictures.map(({ sizes }) => sizes)).toEqual(
    expect.arrayContaining(["192x192", "512x512"]),
  );
  for (const { src, sizes } of pictures) {
    expect((await pictureAt(page, src)).size, src).toBe(sizes);
  }

  await caption(page, "A phone gets this name and this icon from Armonic");
  await page.setViewportSize(FROM_HOME_UPRIGHT);
  await showHomeScreen(page, { name: manifest.name, icon: touchIcon ?? "" });
  await page.goto(manifest.start_url);
  await expect(songs(page)).toHaveCount(1);
  await look(page);
  await song(page, "On the music stand").getByRole("link", { name: "Open" }).tap();
  await expect(button(page, "Play")).toBeEnabled({ timeout: 20_000 });
  for (const size of [FROM_HOME_CUT_OFF, FROM_HOME_UPRIGHT, FROM_HOME_SIDEWAYS]) {
    await page.setViewportSize(size);
    await expectToFit(page);
  }
  const more = (await boxOf(notes(page))).height - inSafari.height;
  expect(more, "pixels that the notes get in addition").toBeGreaterThan(15);
  await button(page, "Play").tap();
  await songPast(page, 3, KNOWN.seconds);
});

test("If the song that was open has been deleted in the meantime, the icon on the home screen opens the list", async ({
  page,
  armonic,
  context,
}) => {
  await openSong(page, armonic, "Soon gone", MIX);
  const { start_url } = await manifestOf(page);
  await caption(
    page,
    "I delete the song on another device. Then I open Armonic from the home screen",
  );
  const other = await context.newPage();
  await other.goto("/");
  await song(other, "Soon gone").getByRole("button", { name: "Delete" }).tap();
  await other.getByRole("alertdialog").getByRole("button", { name: "Delete" }).tap();
  await expect(songs(other)).toHaveCount(0);
  await other.close();
  await page.goto(start_url);
  await expect(page.getByText("No songs yet")).toBeVisible();
  await look(page);
});

/** For the film: the home screen of a phone, with the name and the icon that it gets from Armonic. */
async function showHomeScreen(page: Page, { name, icon }: { name: string; icon: string }) {
  if (!FILMING) {
    return;
  }
  await page.evaluate(
    ({ name, icon }) => {
      const screen = document.createElement("div");
      screen.style.cssText = `position: fixed; inset: 0; z-index: 9999; padding: 80px 28px;
        background: linear-gradient(#334155, #0f172a); color: white; font: 13px system-ui`;
      screen.innerHTML = `<div style="width: 64px; text-align: center">
        <img alt="" src="${icon}" style="width: 64px; border-radius: 15px"><br>${name}</div>`;
      document.body.append(screen);
    },
    { name, icon },
  );
  await look(page);
}
