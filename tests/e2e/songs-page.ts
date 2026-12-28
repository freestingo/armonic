import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { FILMING, look } from "./film";

export type TestFile = string | { name: string; mimeType: string; buffer: Buffer };

/** The first bars of a prelude, played on Armonic's own piano. Its title is "Prelude (MP3)", and so on. */
export const prelude = (format: string) => `tests/songs/prelude.${format}`;

export async function openSongs(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Songs" })).toBeVisible();
}

export const songs = (page: Page) =>
  page.getByRole("list", { name: "Songs" }).getByRole("listitem");
export const song = (page: Page, title: string) => songs(page).filter({ hasText: title });
export const uploads = (page: Page) =>
  page.getByRole("list", { name: "Uploads" }).getByRole("listitem");

export async function pickFile(page: Page, file: TestFile) {
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add a song" }).click();
  await (await choosing).setFiles(file);
}

export async function addSong(page: Page, file: TestFile, kind = "A mix") {
  await pickFile(page, file);
  await page.getByRole("dialog").getByRole("button", { name: kind }).click();
}

/** Downloads one of the results of a song, such as "MIDI". */
export async function save(page: Page, title: string, what: string) {
  await song(page, title).getByRole("button", { name: "Download" }).click();
  const file = page.getByRole("menuitem", { name: what });
  await expect(file).toBeVisible();
  await look(page);
  const saving = page.waitForEvent("download");
  await file.click();
  const download = await saving;
  // While this menu fades out, there would be two if the next one opened already.
  await expect(page.getByRole("menu")).toHaveCount(0);
  return { name: download.suggestedFilename(), content: readFileSync(await download.path()) };
}

/**
 * Gives a song another name. The old one is selected, so that typing replaces it. Nobody sees
 * another device in the film, so it doesn't have to take its time.
 */
export async function rename(page: Page, title: string, name: string, isOnFilm = FILMING) {
  await song(page, title)
    .getByRole("button", { name: `Rename ${title}` })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Name" })).toBeFocused();
  if (isOnFilm) {
    await look(page);
    await page.keyboard.type(name, { delay: 70 });
    await look(page);
  } else {
    await page.keyboard.type(name);
  }
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
}

/** Sends a file straight to the server, past the checks that the page makes before an upload. */
export const upload = (page: Page, name: string, data: Buffer) =>
  page.request.post(`/api/songs?${new URLSearchParams({ name, kind: "mix" })}`, {
    headers: { origin: new URL(page.url()).origin, "content-type": "application/octet-stream" },
    data,
  });

/** On the page with the settings. The folder is given as seen from the drive. */
export async function chooseFolder(page: Page, folder: string) {
  await page.getByRole("textbox", { name: "Folder" }).fill(folder);
  await page.getByRole("button", { name: "Use this folder" }).click();
  // Until then, the page may still say that it can't reach another folder with the same name.
  await expect(page.getByRole("status")).toContainText(
    new RegExp(`keeps new songs in .*/${folder}`),
  );
}

/** A WAV file without any sound. The low rate keeps long ones small. */
export function silence(name: string, seconds: number, rate = 1000) {
  const buffer = Buffer.alloc(44 + seconds * rate * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(buffer.length - 44, 40);
  return { name, mimeType: "audio/wav", buffer };
}
