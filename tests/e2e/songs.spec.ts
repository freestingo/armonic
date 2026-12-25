import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { DRIVE, expect, test } from "./armonic";
import { testWithConnection } from "./connection";
import { caption, look } from "./film";
import { key } from "./piano-page";
import {
  addSong,
  openSongs,
  pickFile,
  prelude,
  silence,
  song,
  songs,
  upload,
  uploads,
} from "./songs-page";

test("When I choose an audio file and say whether it's a mix or solo piano, it's uploaded and appears in the list of songs", async ({
  page,
  armonic,
}) => {
  await openSongs(page);
  await expect(songs(page)).toHaveCount(0);
  await look(page);

  await pickFile(page, prelude("mp3"));
  await expect(page.getByRole("dialog")).toContainText("Prelude (MP3)");
  await look(page);
  await page.getByRole("dialog").getByRole("button", { name: "A mix" }).click();
  await expect(song(page, "Prelude (MP3)")).toContainText("Mix");
  await look(page);

  await addSong(page, prelude("flac"), "Solo piano");
  await expect(song(page, "Prelude (FLAC)")).toContainText("Solo piano");
  await expect(uploads(page)).toHaveCount(0);
  await look(page);

  // They're on the server, exactly as they were on this computer, and not only on this page.
  await page.reload();
  await expect(songs(page)).toHaveCount(2);
  const stored = await armonic.run(`cd ${DRIVE}/armonic/stems && sha256sum */original.*`);
  for (const format of ["mp3", "flac"]) {
    const original = createHash("sha256")
      .update(readFileSync(prelude(format)))
      .digest("hex");
    expect(stored).toMatch(new RegExp(`^${original}  [0-9a-f]+/original\\.${format}$`, "m"));
  }
});

test("I can add MP3, M4A, FLAC, WAV and OGG files. Anything else is refused, and I see why", async ({
  page,
  armonic,
}) => {
  await openSongs(page);
  for (const format of ["mp3", "m4a", "flac", "wav", "ogg"]) {
    await addSong(page, prelude(format));
    await expect(song(page, `Prelude (${format.toUpperCase()})`)).toContainText("0:07");
  }
  await look(page);

  const others = [
    { name: "shopping list.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("Milk, eggs") },
    { name: "holiday.m4a", mimeType: "audio/mp4", buffer: readFileSync("tests/songs/video.mp4") },
  ];
  for (const file of others) {
    await pickFile(page, file);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(`${file.name} can't be added`);
    await expect(dialog).toContainText("Armonic takes MP3, M4A, FLAC, WAV and OGG files");
    await expect(dialog.getByRole("button", { name: "A mix" })).toHaveCount(0);
    await look(page);
    await dialog.getByRole("button", { name: "Close" }).click();

    // The page looks at a file before it uploads it. The server doesn't rely on that.
    const answer = await upload(page, file.name, file.buffer);
    expect(answer.status()).toBe(415);
    expect((await answer.json()).problem).toContain("Armonic takes MP3");
  }
  await page.reload();
  await expect(songs(page)).toHaveCount(5);
  expect(await armonic.songsIn("armonic/stems")).toHaveLength(2 * 5);
});

test.describe("on a bad connection", () => {
  const test = testWithConnection;
  test.use({ expectedProblems: [/Failed to load resource/] });

  test("While a song uploads, I see how far it is. If the connection breaks, I see that and can try again, and no half song ends up in the list", async ({
    page,
    armonic,
    browser,
    connection,
  }) => {
    await openSongs(page);
    await caption(page, "The connection is slow");
    connection.limitUploadsTo(4_000_000);
    await addSong(page, silence("Night train.wav", 60, 192_000));

    const progress = uploads(page).getByRole("progressbar");
    const percent = async () => Number(await progress.getAttribute("aria-valuenow"));
    await expect.poll(percent).toBeGreaterThan(5);
    const before = await percent();
    await expect.poll(percent).toBeGreaterThan(before + 20);
    // From here on almost nothing gets through, so the song can't arrive before the connection breaks.
    connection.limitUploadsTo(1000);
    expect(await percent()).toBeLessThan(100);
    expect(await armonic.songsIn("armonic/stems")).toContain("song.part");

    connection.cut();
    await expect(uploads(page)).toContainText("The connection broke");
    await look(page);
    // What someone else sees at that moment. On the server, nothing is left of the song either.
    const other = await browser.newPage();
    await other.goto(armonic.url);
    await expect(other.getByText("No songs yet")).toBeVisible();
    await other.close();
    await expect.poll(() => armonic.songsIn("armonic/stems")).toEqual([]);

    await caption(page, "The connection is back");
    connection.restore();
    await uploads(page).getByRole("button", { name: "Try again" }).click();
    await expect(song(page, "Night train")).toContainText("1:00");
    await expect(uploads(page)).toHaveCount(0);
    await look(page);
    await page.reload();
    await expect(songs(page)).toHaveCount(1);
    expect(await armonic.songsIn("armonic/stems")).toEqual(["song", "song/original.wav"]);
  });
});

test("A song can be up to 30 minutes long. A longer file is refused, because it would keep the laptop busy for more than three hours", async ({
  page,
}) => {
  await openSongs(page);
  await addSong(page, silence("Thirty minutes.wav", 30 * 60));
  await expect(song(page, "Thirty minutes")).toContainText("30:00");
  await look(page);

  const tooLong = silence("Half an hour and a bit.wav", 30 * 60 + 5);
  await pickFile(page, tooLong);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("It's 30:05 long, and a song can be up to 30 minutes long");
  await look(page);
  await dialog.getByRole("button", { name: "Close" }).click();

  const answer = await upload(page, tooLong.name, tooLong.buffer);
  expect(answer.status()).toBe(415);
  expect((await answer.json()).problem).toContain("up to 30 minutes long");
  await page.reload();
  await expect(songs(page)).toHaveCount(1);
});

test.describe("as Zoë, in Tokyo", () => {
  // Tailscale tells Armonic who is visiting. Names with special letters arrive like this.
  test.use({
    timezoneId: "Asia/Tokyo",
    extraHTTPHeaders: { "Tailscale-User-Name": "=?utf-8?q?Zo=C3=AB_M=C3=BCller?=" },
  });

  test("The list shows each song's title, who added it and when", async ({ page }) => {
    const now = () =>
      new Date().toLocaleString("en-GB", {
        ...{ day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
        timeZone: "Asia/Tokyo",
      });
    await openSongs(page);
    const before = now();
    // One file knows its title. The other one only has a name.
    await addSong(page, prelude("ogg"));
    await expect(songs(page)).toHaveCount(1);
    await addSong(page, silence("Evening walk.wav", 95));
    await expect(songs(page)).toHaveCount(2);
    const added = new RegExp(`Added by Zoë Müller on (${before}|${now()})`);
    await expect(songs(page).nth(0)).toContainText("Evening walk");
    await expect(songs(page).nth(0)).toContainText(added);
    await expect(songs(page).nth(1)).toContainText("Prelude (OGG)");
    await expect(songs(page).nth(1)).toContainText(added);
    await look(page);
  });
});

test("I can delete a song with all its files, after confirming it", async ({ page, armonic }) => {
  await openSongs(page);
  for (const format of ["mp3", "ogg"]) {
    await addSong(page, prelude(format));
    await expect(song(page, `Prelude (${format.toUpperCase()})`)).toBeVisible();
  }
  const files = () => armonic.songsIn("armonic/stems");
  const both = ["song", "song", "song/original.mp3", "song/original.ogg"];
  expect(await files()).toEqual(both);

  const deleteButton = song(page, "Prelude (MP3)").getByRole("button", { name: "Delete" });
  await deleteButton.click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Delete Prelude (MP3)?");
  await look(page);
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toHaveCount(0);
  await expect(songs(page)).toHaveCount(2);
  expect(await files()).toEqual(both);

  await deleteButton.click();
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(songs(page)).toHaveCount(1);
  await look(page);
  await page.reload();
  await expect(songs(page)).toHaveCount(1);
  await expect(song(page, "Prelude (OGG)")).toBeVisible();
  expect(await files()).toEqual(["song", "song/original.ogg"]);
});

test.describe("in a hurry", () => {
  // Node gives up on a request after five minutes, unless the app says otherwise. Here it already
  // does after a second.
  test.use({
    runFirst: `
      import http from "node:http";
      const { createServer } = http;
      const hurry = { requestTimeout: 1000, headersTimeout: 1000, connectionsCheckingInterval: 100 };
      http.createServer = (options, handler) => createServer({ ...hurry, ...options }, handler);`,
  });

  test("An upload may take as long as it needs", async ({ page, armonic }) => {
    await openSongs(page);
    await caption(page, "A song arrives slowly, in small parts");
    const file = readFileSync(prelude("wav"));
    const parts = 15;
    const status = await new Promise((resolve, reject) => {
      const address = `${armonic.url}/api/songs?name=slow.wav&kind=mix`;
      const headers = { origin: armonic.url, "content-length": file.length };
      const upload = request(address, { method: "POST", headers }, (response) => {
        resolve(response.resume().statusCode);
      }).on("error", reject);
      let sent = 0;
      const timer = setInterval(() => {
        const part = (index: number) => Math.floor((index / parts) * file.length);
        upload.write(file.subarray(part(sent), part(sent + 1)));
        sent += 1;
        if (sent === parts) {
          clearInterval(timer);
          upload.end();
        }
      }, 200);
    });
    expect(status).toBe(201);
    await page.reload();
    await expect(songs(page)).toHaveCount(1);
    await look(page);
  });
});

test("However many songs there are, the piano stays in view", async ({ page }) => {
  await openSongs(page);
  for (let i = 1; i <= 12; i++) {
    const answer = await upload(page, `Song ${i}.wav`, silence("", 1).buffer);
    expect(answer.status()).toBe(201);
  }
  await page.reload();
  await expect(songs(page)).toHaveCount(12);
  await expect(key(page, "C4")).toBeInViewport({ ratio: 1 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(overflow).toBe(0);
  await look(page);
  await songs(page).last().scrollIntoViewIfNeeded();
  await expect(songs(page).last()).toBeInViewport();
  await look(page);
});
