import { readFileSync } from "node:fs";
import { expect, test } from "./armonic";
import { testWithConnection } from "./connection";
import { caption, look } from "./film";
import { standInLaptop } from "./laptop";
import { addSong, openSongs, prelude, rename, save, silence, song, songs } from "./songs-page";

/** A name that nobody wants to keep. Many recordings are called something like that. */
const NAMELESS = silence("Track 07.wav", 8);

const recording = readFileSync(prelude("flac"));
const separated = { "backing.flac": recording, "piano.flac": recording };
const transcribed = { "piano.mid": readFileSync("tests/songs/prelude.mid") };

test("I can give a song another name. It then appears in the list, in the study view and in the names of the files that I download", async ({
  page,
  armonic,
}) => {
  const laptop = standInLaptop(armonic.url);
  const heading = (name: string) => page.getByRole("heading", { name, exact: true });
  const addresses = new Set<string>();
  page.on("download", (download) => addresses.add(download.url()));
  await openSongs(page);
  await addSong(page, NAMELESS, "A mix");
  for (const results of [separated, transcribed]) {
    await laptop.takeStep();
    await laptop.finishStep(results);
  }
  await expect(song(page, "Track 07")).toContainText("Done");
  // Browsers remember what they had before, so this one has already seen the song and a file.
  await song(page, "Track 07").getByRole("link", { name: "Open" }).click();
  await expect(heading("Track 07")).toBeVisible();
  await look(page);
  await page.getByRole("link", { name: "Songs" }).click();
  expect((await save(page, "Track 07", "MIDI file")).name).toBe("Track 07 (piano).mid");

  await rename(page, "Track 07", "Evening Waltz");
  await expect(song(page, "Evening Waltz")).toContainText("Done");
  await expect(songs(page)).toHaveCount(1);
  await expect(page.getByText("Track 07")).toHaveCount(0);
  await look(page);

  const saved = [];
  for (const what of ["MIDI file", "Backing track", "Isolated piano"]) {
    saved.push(await save(page, "Evening Waltz", what));
  }
  expect(saved).toEqual([
    { name: "Evening Waltz (piano).mid", content: transcribed["piano.mid"] },
    { name: "Evening Waltz (backing track).flac", content: recording },
    { name: "Evening Waltz (piano).flac", content: recording },
  ]);
  // A browser may keep a file for a year, together with its name. So the MIDI file, which was
  // saved twice, needs an address of its own for each name.
  expect(addresses.size).toBe(4);
  await caption(page, `The files are called ${saved.map(({ name }) => name).join(", ")}`);

  await song(page, "Evening Waltz").getByRole("link", { name: "Open" }).click();
  await expect(heading("Evening Waltz")).toBeVisible();
  await look(page);
  await page.reload();
  await expect(heading("Evening Waltz")).toBeVisible();
});

test("I can do that while the laptop works on the song, and the work goes on. My other devices show the new name by themselves", async ({
  page,
  armonic,
  browser,
}) => {
  const laptop = standInLaptop(armonic.url);
  await openSongs(page);
  await addSong(page, NAMELESS, "A mix");
  await laptop.takeStep();
  await laptop.report(0.3, 20 * 60);
  const other = await browser.newPage();
  await other.goto(armonic.url);
  for (const device of [page, other]) {
    await expect(song(device, "Track 07")).toContainText("about 20 minutes left");
  }
  await look(page);

  await rename(page, "Track 07", "Evening Waltz");
  await laptop.report(0.6, 11 * 60);
  for (const device of [page, other]) {
    await expect(song(device, "Evening Waltz")).toContainText("about 11 minutes left");
    await expect(songs(device)).toHaveCount(1);
  }
  await look(page);
  await laptop.finishStep(separated);
  await laptop.takeStep();
  await laptop.finishStep(transcribed);
  await expect(song(page, "Evening Waltz")).toContainText("Done");
  // Nothing started over.
  expect(laptop.given).toEqual(["separate", "transcribe"]);
  await look(page);

  await caption(page, "Another device renames the song");
  await rename(other, "Evening Waltz", "Morning Train", false);
  await expect(song(page, "Morning Train")).toContainText("Done");
  await look(page);

  await song(page, "Morning Train").getByRole("link", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name: "Morning Train" })).toBeVisible();
  await caption(page, "It does that again while the song is open here");
  await rename(other, "Morning Train", "Blue Lake", false);
  await expect(page.getByRole("heading", { name: "Blue Lake" })).toBeVisible();
  await look(page);
  await other.close();
});

test.describe("on a bad connection", () => {
  const test = testWithConnection;
  test.use({ expectedProblems: [/Failed to load resource/] });

  test("An empty name can't be saved. If Armonic can't be reached, I see that and can try again", async ({
    page,
    connection,
  }) => {
    await openSongs(page);
    await addSong(page, NAMELESS);
    const renameButton = song(page, "Track 07").getByRole("button", { name: "Rename" });
    const dialog = page.getByRole("dialog");
    const name = dialog.getByRole("textbox", { name: "Name" });
    const saveButton = dialog.getByRole("button", { name: "Save" });
    await renameButton.click();
    for (const nothing of ["", "   "]) {
      await name.fill(nothing);
      await expect(saveButton).toBeDisabled();
      await name.press("Enter");
      await expect(dialog).toBeVisible();
    }
    await look(page);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    await renameButton.click();
    await expect(name).toHaveValue("Track 07");
    await name.fill("Evening Waltz");
    await caption(page, "The connection breaks");
    connection.cut();
    await saveButton.click();
    await expect(dialog.getByRole("alert")).toContainText("Armonic can't be reached");
    await look(page);
    await caption(page, "The connection is back");
    const answer = page.waitForResponse((response) => response.ok());
    connection.restore();
    await answer;
    // The question waited all the time, with the new name in it.
    await expect(name).toHaveValue("Evening Waltz");
    await saveButton.click();
    await expect(dialog).toHaveCount(0);
    await expect(song(page, "Evening Waltz")).toBeVisible();
    await expect(songs(page)).toHaveCount(1);
    await look(page);
  });
});
