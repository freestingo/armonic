import { readFileSync } from "node:fs";
import { expect, test } from "./armonic";
import { look } from "./film";
import { standInLaptop } from "./laptop";
import { key, openPiano, pressAndHold } from "./piano-page";
import { pickFile, prelude, rename, song } from "./songs-page";
import { button, setSpeed, songPast, soundName } from "./study-page";

// Shown on every PR, so that you can see and hear that the main features still work.
// Every new feature gets a short moment here. It may last a minute at most.
test("Tour of the main features", async ({ page, armonic, sound }) => {
  await openPiano(page);
  await look(page);
  await pickFile(page, prelude("mp3"));
  await look(page);
  await page.getByRole("dialog").getByRole("button", { name: "A mix" }).click();
  await expect(song(page, "Prelude (MP3)")).toBeVisible();
  // While the question fades out, it still covers the keys.
  await expect(page.locator("[data-slot=dialog-overlay]")).toHaveCount(0);
  await look(page);

  const worker = standInLaptop(armonic.url, { name: "Fast laptop", hasCard: true });
  const recording = readFileSync(prelude("flac"));
  await worker.takeStep();
  await worker.report(0.6, 9 * 60);
  await expect(song(page, "Prelude (MP3)")).toContainText("Isolating the piano on Fast laptop");
  await look(page);
  await worker.finishStep({ "backing.flac": recording, "piano.flac": recording });
  await worker.takeStep();
  await worker.finishStep({ "piano.mid": readFileSync("tests/songs/prelude.mid") });
  await expect(song(page, "Prelude (MP3)")).toContainText("Done");
  await rename(page, "Prelude (MP3)", "Prelude in C");
  await expect(song(page, "Prelude in C")).toContainText("Done");
  await look(page);

  await song(page, "Prelude in C").getByRole("link", { name: "Open" }).click();
  await button(page, "Play").click();
  // First together with the MIDI piano, and then only the original
  await songPast(page, 2, 7.4);
  await soundName(page, "MIDI piano").click();
  await songPast(page, 3.8, 7.4);
  // Both again, at half the speed, and the same bar twice
  await soundName(page, "MIDI piano").click();
  await setSpeed(page, 50);
  await button(page, "Passage begins here").click();
  await songPast(page, 6, 7.4);
  await button(page, "Passage ends here").click();
  await page.waitForTimeout(3500);
  // The same song, still playing, on a screen as small as that of a phone
  const laptop = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.setViewportSize({ width: 750, height: 342 });
  await expect(button(page, "Volumes")).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(3500);
  const [studied, music] = [Date.now(), await sound.heard()];
  expect(music.level(studied - 5000, studied)).toBeGreaterThan(-40);
  // When the page loads again, the song is still at the same place, with its speed and its passage
  await page.goto(page.url());
  await expect(button(page, "Repeat the passage")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Speed")).toContainText("50%");
  await page.waitForTimeout(1500);
  await page.setViewportSize(laptop);
  await page.getByRole("link", { name: "Songs" }).click();
  // Until the list is here, the song's page stays, which has a piano too.
  await expect(page.getByRole("heading", { name: "Songs" })).toBeVisible();
  await expect(key(page, "C4")).toBeEnabled();

  // The first bars of Bach's Prelude in C major, played softly and then louder.
  const bars = ["C4 E4 G4 C5 E5 G4 C5 E5", "C4 D4 A4 D5 F5 A4 D5 F5", "B3 D4 G4 D5 F5 G4 D5 F5"];
  const notes = [...bars, "C4 E4 G4 C5 E5"].join(" ").split(" ");
  for (const [index, name] of notes.entries()) {
    await pressAndHold(page, key(page, name), 0.25 + (0.7 * index) / notes.length);
    await expect(page.getByTestId("note-name")).toHaveText(name);
    await page.waitForTimeout(index === notes.length - 1 ? 1500 : 170);
    await page.mouse.up();
  }

  const heard = await sound.heard();
  for (const pressed of heard.presses.slice(-notes.length)) {
    expect(heard.level(pressed + 40, pressed + 160)).toBeGreaterThan(-50);
  }
});
