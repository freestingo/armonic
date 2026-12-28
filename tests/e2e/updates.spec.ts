import { readFileSync } from "node:fs";
import { caption, look } from "./film";
import { test as base, expect } from "./fixtures";
import { standInLaptop } from "./laptop";
import { buildDates } from "./machine";
import { openPiano } from "./piano-page";
import { chooseFolder, song, songs } from "./songs-page";
import { BROKEN, IGNORES_STOP, STARTS_UNLESS_STUCK, startVps, type Vps } from "./vps";

const test = base.extend<object, { vps: Vps }>({
  vps: [
    async ({ browser }, use) => {
      const vps = await startVps();
      try {
        // Like in docs/install.md, except for the login to Tailscale.
        await vps.release("1");
        // Docker leaves this folder behind if it's faster than the updater, and it belongs to root.
        await vps.run("mkdir /opt/armonic/audio");
        await vps.run("cd /opt/armonic && docker compose up --detach updater");
        await vps.waitForVersion("1");
        const page = await browser.newPage();
        await page.goto(`${vps.url}/settings`);
        await chooseFolder(page, "stems");
        await page.close();
        await use(vps);
      } finally {
        await vps.remove();
      }
    },
    { scope: "worker", timeout: 180_000 },
  ],
  baseURL: async ({ vps }, use) => use(vps.url),
});
// The tests follow each other on the same server.
test.describe.configure({ mode: "serial" });
// A small window, so that the version is large enough to read in the film.
test.use({
  viewport: { width: 800, height: 450 },
  // The page keeps asking for news. While a version is replaced, nobody answers, and the
  // browser logs that.
  expectedProblems: [/Failed to load resource: net::ERR_/],
});

test("At most ten minutes after a merge, the new version runs on my VPS without me doing anything", async ({
  page,
  vps,
}) => {
  await openPiano(page);
  await expect(page.getByTestId("version")).toHaveText("1");

  await caption(page, "Version 2 is merged");
  // The next update then finds a database like the one a crash leaves behind.
  await vps.release("2", { command: IGNORES_STOP });
  await vps.waitForVersion("2");
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("2");
  await caption(page, "The VPS installed it by itself");

  // The VPS only installs newer versions. A merge that changes nothing in the app, such as a new
  // sentence in the documents, has to count as newer too.
  const { first, second } = await buildDates(".");
  expect(second).toBeGreaterThan(first);
});

test("If a new version doesn't start properly, the previous one returns with its database and the app tells me", async ({
  page,
  vps,
}) => {
  const notice = page.getByRole("complementary", { name: "Failed update" });
  await vps.addSong("Prelude in C");
  await openPiano(page);
  await expect(notice).toHaveCount(0);

  await caption(page, "Version 3 is broken on purpose, and ruins the database");
  await vps.release("3", { command: BROKEN.crashes });
  await vps.waitForMessage("Version 3 didn't start properly, so version 2 is back");
  await page.reload();
  await expect(notice).toContainText("The update to version 3 didn't work");
  const today = new Date().toLocaleString("en-GB", { day: "numeric", month: "long" });
  await expect(notice).toContainText(`That was on ${today}`);
  await expect(page.getByTestId("version")).toHaveText("2");
  await expect(songs(page)).toHaveText([/Prelude in C/]);
  expect(await vps.run("cat /opt/armonic/updates/failed.log")).toContain("Something is wrong");
  await caption(page, "Version 2 is back, and the database too");

  // The version that failed isn't tried again, and the notice goes once an update works.
  await vps.release("4");
  await vps.waitForVersion("4");
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("4");
  await expect(notice).toHaveCount(0);
  await expect(songs(page)).toHaveText([/Prelude in C/]);
  const log = await vps.run("docker logs updater-armonic 2>&1");
  expect(log.split("Installing version 3")).toHaveLength(2);
  // Old versions don't fill the disk.
  await expect.poll(vps.versions).toEqual(["4"]);
  await caption(page, "Version 4 works, so the message is gone");
});

test("A version that didn't come from an approved change isn't installed", async ({
  page,
  vps,
}) => {
  await openPiano(page);
  await caption(page, "Someone publishes version 5 without approval");
  await vps.release("5", { signed: false });
  await vps.waitForMessage(
    "Version 5 isn't installed, because its signature couldn't be confirmed",
  );
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("4");
  await caption(page, "The VPS refuses it");

  // An old version was approved once, but it may not understand the database any more.
  await caption(page, "Someone publishes the old version 2 again");
  await vps.makeLatest("2");
  await vps.waitForMessage("Version 2 isn't installed, because it isn't newer than version 4");
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("4");
  await caption(page, "The VPS refuses that too");
});

test("If the VPS loses power in the middle of an update, the previous version returns with its database", async ({
  page,
  vps,
}) => {
  await openPiano(page);
  await caption(page, "The power fails while version 6 is being installed");
  await vps.release("6", { command: BROKEN.hangs });
  await vps.waitForMessage("Installing version 6");
  await expect
    .poll(() => vps.run("docker inspect --format '{{.Config.Env}}' app-armonic").catch(() => ""))
    .toContain("APP_VERSION=6");
  // The internet is often gone for a while after a power cut, so the way back can't need it.
  await vps.disconnectGitHub();
  await vps.cutPower();
  await vps.waitForVersion("4");
  await vps.reconnectGitHub();

  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("4");
  await expect(page.getByRole("complementary", { name: "Failed update" })).toContainText(
    "The update to version 6 didn't work",
  );
  await expect(songs(page)).toHaveText([/Prelude in C/]);
  await caption(page, "Version 4 is back, and the database too");
});

test("If Tailscale restarts, Armonic can be reached again without me doing anything", async ({
  page,
  vps,
}) => {
  await openPiano(page);
  await caption(page, "Tailscale restarts, and Armonic loses its connection");
  await vps.run("docker restart --time 0 tailscale-armonic");
  await vps.waitForMessage("Tailscale can't reach the app, so the app starts again");
  await vps.waitForVersion("4");
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("4");
  await caption(page, "Armonic is back");
});

test("If even the previous version doesn't start any more, the next version still gets installed", async ({
  page,
  vps,
}) => {
  await vps.release("7", { command: STARTS_UNLESS_STUCK });
  await vps.waitForVersion("7");
  await openPiano(page);
  await caption(page, "Version 8 is broken, and version 7 doesn't start any more either");
  await vps.run("touch /opt/armonic/armonic-data/stuck");
  await vps.release("8", { command: BROKEN.crashes });
  await vps.waitForMessage(
    "Version 8 didn't start properly, and version 7 doesn't start any more either",
  );

  await caption(page, "Version 9 is merged");
  await vps.release("9");
  await vps.waitForVersion("9");
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("9");
  await expect(songs(page)).toHaveText([/Prelude in C/]);
  await caption(page, "Armonic is back, and the database too");
});

test("If a new version runs, but can't open the database, the previous one returns with its database", async ({
  page,
  vps,
}) => {
  const before = await vps.health();
  await vps.addSong("Evening walk");
  await openPiano(page);
  await caption(page, "Version 10 runs, but it has ruined the database");
  await vps.release("10", { command: BROKEN.runs });
  await vps.waitForMessage("Installing version 10");
  await caption(page, "The VPS installs it and asks whether all is well");
  await vps.waitForMessage(
    `Version 10 didn't start properly, so version ${before?.version} is back`,
  );
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText(before?.version ?? "");
  await expect(song(page, "Evening walk")).toBeVisible();
  await caption(page, "The version before is back, and the database too");
});

test("If a network drive only arrives after a restart of the server, Armonic finds it without me doing anything", async ({
  page,
  vps,
}) => {
  await vps.connectDrive();
  await vps.run(`
    cd /opt/armonic
    echo AUDIO_ROOT=/mnt/drive/armonic >> .env
    flock .update-lock docker compose up --detach`);
  // The folder that was chosen before isn't inside of the new one.
  await vps.waitForFolder(false);
  await page.goto("/settings");
  await chooseFolder(page, "stems");
  await vps.addSong("Night train");
  await openPiano(page);
  await expect(song(page, "Night train")).toBeVisible();

  const notice = page.getByRole("complementary", { name: "Audio files" });
  await caption(page, "The server restarts, and Armonic is faster than the network drive");
  await vps.cutPower();
  await vps.waitForFolder(false);
  await openPiano(page);
  await expect(notice).toContainText("/mnt/drive/armonic/stems");
  await caption(page, "Now the network drive is there too");
  await vps.connectDrive();
  await vps.waitForMessage("The folder with the audio files is back, so the app starts again");
  await vps.waitForFolder(true);
  await openPiano(page);
  await expect(notice).toHaveCount(0);
  await vps.addSong("Morning train");
  await openPiano(page);
  await expect(song(page, "Morning train")).toBeVisible();
  await caption(page, "Armonic has found it");
});

test("If Armonic updates itself while the laptop is working on a song, the work goes on afterwards", async ({
  page,
  vps,
}) => {
  // The laptop needs the key from this file. Only the owner of the folder can read it.
  expect(await vps.run("stat -c '%U %a' /opt/armonic/.env")).toBe("owner 600");
  const laptop = standInLaptop(vps.url, { key: await vps.laptopKey() });
  await vps.addSong("Night walk");
  await vps.addSong("Day walk");
  const step = await laptop.takeStep();
  await laptop.report(0.3);
  await openPiano(page);
  const working = songs(page).filter({ hasText: "Writing down the notes" });
  await expect(working.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "30");
  await look(page);

  await caption(page, "Version 11 is merged while the laptop is working");
  await vps.release("11");
  await vps.waitForVersion("11");
  await laptop.report(0.6);
  await page.reload();
  await expect(page.getByTestId("version")).toHaveText("11");
  await expect(working.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60");
  await caption(page, "The laptop simply goes on");

  await laptop.finishStep({
    "piano.flac": readFileSync("tests/songs/prelude.flac"),
    "piano.mid": readFileSync("tests/songs/prelude.mid"),
  });
  await expect(songs(page).filter({ hasText: "Done" })).toHaveCount(1);
  // The new version also hands out the next song.
  const next = await laptop.takeStep();
  expect(next?.song).toMatch(/^[0-9a-f]{12}$/);
  expect(next?.song).not.toBe(step?.song);
  await look(page);
});
