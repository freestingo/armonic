import { readFileSync } from "node:fs";
import { DRIVE, expect, test } from "./armonic";
import { caption, look } from "./film";
import { addSong, openSongs, prelude, silence, song, songs, upload, uploads } from "./songs-page";

test.describe("when requests come from another website", () => {
  test.use({ expectedProblems: [/status of 403/] });

  test("Other websites that I visit can't add songs, delete them or change the folder", async ({
    page,
    armonic,
  }) => {
    await openSongs(page);
    await addSong(page, prelude("mp3"));
    await expect(songs(page)).toHaveCount(1);

    // The page does its normal work, but every change that it asks for seems to come from elsewhere.
    await caption(page, "From here on, every change seems to come from another website");
    const answers: number[] = [];
    await page.route("**", async (route) => {
      const request = route.request();
      if (request.method() === "GET") {
        return route.continue();
      }
      const elsewhere = { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" };
      const response = await route.fetch({
        headers: { ...request.headers(), ...elsewhere },
        // Playwright can't see the file in an upload, so it has to be added again.
        postData: request.postDataBuffer() ?? readFileSync(prelude("ogg")),
      });
      answers.push(response.status());
      return route.fulfill({ response });
    });
    await addSong(page, prelude("ogg"));
    await expect(uploads(page)).toContainText("the song wasn't added");
    await look(page);
    await song(page, "Prelude (MP3)").getByRole("button", { name: "Delete" }).click();
    const question = page.getByRole("alertdialog");
    await question.getByRole("button", { name: "Delete" }).click();
    await expect(question.getByRole("alert")).toBeVisible();
    await look(page);
    await page.goto("/settings");
    await page.getByRole("textbox", { name: "Folder" }).fill("elsewhere");
    await page.getByRole("button", { name: "Use this folder" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await look(page);
    expect(answers).toEqual([403, 403, 403]);

    await page.unroute("**");
    await page.reload();
    await expect(page.getByRole("status")).toContainText(`${DRIVE}/armonic/stems`);
    await openSongs(page);
    await expect(songs(page)).toHaveText([/Prelude \(MP3\)/]);
    await look(page);
    expect(await armonic.songsIn("armonic/stems")).toEqual(["song", "song/original.mp3"]);
  });
});

test.describe("without a place for audio files", () => {
  test.use({ folder: null, allowed: false });

  test("If the installation doesn't say where audio files may go, the app takes no songs and shows the way to the guide", async ({
    page,
  }) => {
    await openSongs(page);
    const notice = page.getByRole("complementary", { name: "Audio files" });
    await expect(notice).toContainText("Armonic doesn't know yet where it may keep audio files");
    await expect(notice.getByRole("link", { name: "The installation guide" })).toHaveAttribute(
      "href",
      /^https:\/\/github\.com\/freestingo\/armonic\/blob\/main\/docs\/install\.md#/,
    );
    await expect(page.getByRole("button", { name: "Add a song" })).toBeDisabled();
    const answer = await upload(page, "Song.wav", silence("", 1).buffer);
    expect(answer.status()).toBe(503);
    await look(page);
  });
});

test.describe("while Armonic restarts", () => {
  // The browser logs every request that nobody answers, and why the page couldn't be loaded.
  test.use({ expectedProblems: [/Failed to load resource|Armonic doesn't answer/] });

  test("If Armonic is restarting when I open one of its pages, such as during an update, I see a clear message and can try again", async ({
    page,
    armonic,
  }) => {
    const message = page.getByRole("alert");
    const tryAgain = page.getByRole("button", { name: "Try again" });
    await openSongs(page);
    await addSong(page, prelude("mp3"));
    await expect(songs(page)).toHaveCount(1);

    await caption(page, "Armonic stops, as it does for a moment during an update");
    await armonic.stop();
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(message).toContainText("Armonic may be restarting");
    await look(page);
    await tryAgain.click();
    await expect(tryAgain).toBeEnabled();
    await expect(message).toContainText("Armonic may be restarting");

    await caption(page, "Armonic runs again");
    await armonic.start();
    await tryAgain.click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await look(page);

    // While Armonic restarts, Tailscale answers in its place, with an empty page.
    await caption(page, "The same through Tailscale, which answers while Armonic is gone");
    await page.route("**", (route) => route.fulfill({ status: 502 }));
    await page.getByRole("link", { name: "Songs" }).click();
    await expect(message).toContainText("Armonic may be restarting");
    await look(page);
    await page.unroute("**");
    await tryAgain.click();
    await expect(song(page, "Prelude (MP3)")).toBeVisible();
    await look(page);
  });
});

test.describe("with a damaged database", () => {
  // The browser logs that the server has a problem, and why the page couldn't be loaded.
  test.use({ expectedProblems: [/status of 500|Failed query: select .* from "songs"/] });

  test("If Armonic is running but has a problem, it says so, and doesn't claim to be restarting", async ({
    page,
    armonic,
  }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await caption(page, "The list of songs gets lost, while Armonic is running");
    await armonic.run(`node -e '
      const { DatabaseSync } = require("node:sqlite");
      new DatabaseSync("/data/armonic.db").exec("DROP TABLE songs");'`);
    await page.getByRole("link", { name: "Songs" }).click();
    const message = page.getByRole("alert");
    await expect(message).toContainText("Armonic is running, but something is wrong with it");
    await expect(message).not.toContainText("restarting");
    await look(page);
    // It's the same if the page is opened from outside.
    await page.goto("/");
    await expect(message).toContainText("Armonic is running, but something is wrong with it");
    await expect(message).not.toContainText("restarting");
  });
});
