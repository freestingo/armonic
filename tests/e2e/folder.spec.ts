import { DRIVE, expect, test } from "./armonic";
import { caption, look } from "./film";
import {
  addSong,
  chooseFolder,
  openSongs,
  prelude,
  silence,
  song,
  songs,
  upload,
} from "./songs-page";

const addButton = { name: "Add a song" };

test.describe("before a folder is chosen", () => {
  test.use({ folder: null });

  test("I choose in the app in which folder the audio files are kept, such as armonic/stems on a network drive. If I choose another folder later, new songs go there, and the songs I already have stay where they are", async ({
    page,
    armonic,
  }) => {
    await openSongs(page);
    await expect(page.getByRole("button", addButton)).toBeDisabled();
    await look(page);
    await page.getByRole("link", { name: "Choose a folder" }).click();

    // Armonic stays on the drive that the installation allows.
    await page.getByRole("textbox", { name: "Folder" }).fill("../../etc");
    await page.getByRole("button", { name: "Use this folder" }).click();
    await expect(page.getByRole("alert")).toContainText(`inside ${DRIVE}`);
    await look(page);

    await chooseFolder(page, "armonic/stems");
    await expect(page.getByRole("status")).toContainText(`${DRIVE}/armonic/stems`);
    await look(page);
    await page.getByRole("link", { name: "Songs" }).click();
    await addSong(page, prelude("mp3"));
    await expect(song(page, "Prelude (MP3)")).toBeVisible();
    await look(page);

    await page.getByRole("link", { name: "Settings" }).click();
    await chooseFolder(page, "recordings");
    await look(page);
    await page.getByRole("link", { name: "Songs" }).click();
    await addSong(page, prelude("ogg"));
    await expect(songs(page)).toHaveCount(2);
    await look(page);
    expect(await armonic.songsIn("armonic/stems")).toEqual(["song", "song/original.mp3"]);
    expect(await armonic.songsIn("recordings")).toEqual(["song", "song/original.ogg"]);

    // The song in the first folder still belongs to Armonic.
    await song(page, "Prelude (MP3)").getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(songs(page)).toHaveCount(1);
    expect(await armonic.songsIn("armonic/stems")).toEqual([]);
    expect(await armonic.songsIn("recordings")).toEqual(["song", "song/original.ogg"]);
  });
});

test("If the folder with the audio files can't be reached, the app says so and accepts no new songs. Otherwise they could end up in the wrong place", async ({
  page,
  armonic,
}) => {
  await openSongs(page);
  await addSong(page, prelude("mp3"));
  await expect(songs(page)).toHaveCount(1);
  await look(page);

  await caption(page, "The network drive loses its connection");
  // What's left in its place are empty folders on the server's own disk.
  const stems = `${DRIVE}/armonic/stems`;
  await armonic.run(`mv ${DRIVE} /mnt/gone && install --directory --owner node ${stems}`);
  const answer = await upload(page, "Too late.wav", silence("", 1).buffer);
  expect(answer.status()).toBe(503);
  await page.reload();
  const notice = page.getByRole("complementary", { name: "Audio files" });
  await expect(notice).toContainText("can't be reached");
  await expect(notice).toContainText(stems);
  await expect(page.getByRole("button", addButton)).toBeDisabled();
  await expect(songs(page)).toHaveCount(1);
  await look(page);
  expect(await armonic.run(`ls -A ${stems}`)).toBe("");

  await caption(page, "The network drive is back");
  await armonic.run(`rm -r ${DRIVE} && mv /mnt/gone ${DRIVE}`);
  await page.reload();
  await expect(notice).toHaveCount(0);
  await addSong(page, prelude("ogg"));
  await expect(songs(page)).toHaveCount(2);
  await look(page);
});

test("I can add songs on a network drive that has a clock of its own", async ({
  page,
  armonic,
}) => {
  await openSongs(page);
  await caption(page, "The drive corrects the time of every new file");
  await armonic.correctTimestamps();
  for (const format of ["mp3", "m4a", "flac", "wav", "ogg"]) {
    await addSong(page, prelude(format));
    await expect(song(page, `Prelude (${format.toUpperCase()})`)).toContainText("0:07");
  }
  await look(page);
});

/** The server's clock starts at the time in the file /clock, if there is one. */
const OWN_CLOCK = `
  import { existsSync, readFileSync } from "node:fs";
  if (existsSync("/clock")) {
    const RealDate = Date;
    const ahead = RealDate.parse(readFileSync("/clock", "utf8").trim()) - RealDate.now();
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [RealDate.now() + ahead])); }
      static now() { return RealDate.now() + ahead; }
    };
  }`;

test.describe("over several nights", () => {
  test.use({
    runFirst: OWN_CLOCK,
    // The page keeps asking for news. While Armonic restarts, nobody answers, and the browser
    // logs that.
    expectedProblems: [/Failed to load resource: net::ERR_/],
  });

  test("Every night, the database is copied to the folder with the audio files. The copies of the last 14 days are kept", async ({
    page,
    armonic,
  }) => {
    const copies = `${DRIVE}/armonic/stems/database-copies`;
    const kept = async () => (await armonic.run(`ls ${copies}`)).split("\n");
    const day = (date: number) => `armonic-2027-03-${String(date).padStart(2, "0")}.db`;
    const last = page.getByText(/^The last copy is from/);
    const restartAt = async (time: string) => {
      await armonic.run(`echo ${time} > /clock`);
      await armonic.restart();
    };

    await openSongs(page);
    await addSong(page, prelude("mp3"));
    await expect(songs(page)).toHaveCount(1);
    // Fourteen nights later
    await armonic.run(`cd ${copies} && rm * && touch $(seq -f 'armonic-2027-03-%02g.db' 1 14)`);
    await armonic.run(`chown node ${copies}/*`);

    await restartAt("2027-03-15T02:30:00Z");
    await page.goto("/settings");
    await expect(last).toContainText("14 March");
    expect(await kept()).toHaveLength(14);
    await look(page);

    await caption(page, "It's three o'clock at night");
    await restartAt("2027-03-15T02:59:58Z");
    await expect.poll(kept).toEqual(Array.from({ length: 14 }, (_, i) => day(i + 2)));
    await page.reload();
    await expect(last).toContainText("15 March");
    await look(page);

    await caption(page, "The database gets lost, and last night's copy takes its place");
    await armonic.run(`rm /data/armonic.db* && cp ${copies}/${day(15)} /data/armonic.db`);
    await armonic.run("chown node /data/armonic.db");
    await restartAt("2027-03-16T02:59:58Z");
    await page.goto("/");
    await expect(song(page, "Prelude (MP3)")).toBeVisible();
    await look(page);
    await expect.poll(kept).toEqual(Array.from({ length: 14 }, (_, i) => day(i + 3)));
  });
});
