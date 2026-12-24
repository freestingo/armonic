import { expect, test } from "./fixtures";
import { key, openPiano, pressAndHold } from "./piano-page";

// Shown on every PR, so that you can see and hear that the main features still work.
// Every new feature gets a short moment here. It may last a minute at most.
test("Tour of the main features", async ({ page, sound }) => {
  await openPiano(page);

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
  for (const pressed of heard.presses) {
    expect(heard.level(pressed + 40, pressed + 160)).toBeGreaterThan(-50);
  }
});
