import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const key = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const pause = (page: Page, ms: number) => page.waitForTimeout(ms);

/** Presses the mouse on a key and keeps it down. `height` goes from 0 (back) to 1 (front). */
async function pressAndHold(page: Page, target: Locator, height = 0.8) {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("The key isn't on the screen");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * height);
  await page.mouse.down();
}

async function openPiano(page: Page) {
  await page.goto("/");
  await expect(key(page, "C4")).toBeEnabled({ timeout: 20_000 });
}

test("When I open Armonic, I see a full 88-key piano, from the lowest A to the highest C, that fits my laptop screen without scrolling", async ({
  page,
}) => {
  await openPiano(page);
  await expect(page.getByRole("group", { name: "Piano" }).getByRole("button")).toHaveCount(88);
  await expect(key(page, "A0")).toBeInViewport({ ratio: 1 });
  await expect(key(page, "C8")).toBeInViewport({ ratio: 1 });
  const overflow = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    return { sideways: scrollWidth - innerWidth, down: scrollHeight - innerHeight };
  });
  expect(overflow).toEqual({ sideways: 0, down: 0 });
});

test("When I press a key with the mouse, I hear that note from a real piano recording without a noticeable delay, and the key lights up", async ({
  page,
  sound,
}) => {
  await openPiano(page);
  const notes = [
    { name: "C2", midi: 36 },
    { name: "C4", midi: 60 },
    { name: "A4", midi: 69 },
    { name: "D♯5", midi: 75 },
    { name: "G6", midi: 91 },
  ];
  for (const [index, { name, midi }] of notes.entries()) {
    await pressAndHold(page, key(page, name));
    await expect(key(page, name)).toHaveAttribute("aria-pressed", "true");
    await pause(page, 500);
    const heard = await sound.heard();
    const pressed = heard.presses[index] ?? Number.NaN;
    // The very first press also has to wake up the browser's sound.
    if (index > 0) {
      expect(heard.firstSoundAfter(pressed) - pressed, `delay of ${name}`).toBeLessThan(50);
    }
    const cents = heard.centsFrom(midi, pressed + 80, pressed + 450);
    expect(Math.abs(cents), `${name} is off by ${cents.toFixed(0)} cents`).toBeLessThan(40);
    await page.mouse.up();
    await expect(key(page, name)).toHaveAttribute("aria-pressed", "false");
    await pause(page, 700);
  }
});

test("While I hold the key, the note rings and fades like a real piano. When I let go, it stops softly, without a click", async ({
  page,
  sound,
}) => {
  await openPiano(page);
  await pressAndHold(page, key(page, "C4"));
  await pause(page, 3000);
  const released = Date.now();
  await page.mouse.up();
  await pause(page, 1300);

  const heard = await sound.heard();
  const pressed = heard.presses[0] ?? Number.NaN;
  // A real note drops quickly at first and then lingers, so compare its start with its end.
  const [early, late] = [100, 2600].map((after) =>
    heard.level(pressed + after, pressed + after + 200),
  ) as [number, number];
  expect(late).toBeLessThan(early - 12);
  expect(late, "still ringing while the key is held").toBeGreaterThan(-60);

  expect(heard.level(released + 40, released + 70), "not cut off").toBeGreaterThan(-65);
  expect(heard.level(released + 900, released + 1200), "silent in the end").toBeLessThan(-75);
  const before = heard.biggestJump(released - 150, released - 20);
  expect(heard.biggestJump(released - 20, released + 900), "no click").toBeLessThan(before * 1.3);
});

test("Pressing near the front edge of a key plays louder than pressing near the back, and uses a different recording, not just more volume", async ({
  page,
  sound,
}) => {
  await openPiano(page);
  for (const height of [0.08, 0.95]) {
    await pressAndHold(page, key(page, "C4"), height);
    await pause(page, 900);
    await page.mouse.up();
    await pause(page, 900);
  }
  const heard = await sound.heard();
  const [back, front] = heard.presses as [number, number];
  const part = (pressed: number) => [pressed + 60, pressed + 760] as const;
  expect(heard.level(...part(front))).toBeGreaterThan(heard.level(...part(back)) + 6);
  // Turning up the volume wouldn't change the brightness. A harder strike does.
  expect(heard.brightness(...part(front))).toBeGreaterThan(heard.brightness(...part(back)) * 1.2);
});

test("While I hold a key, I see the name of its note, such as F♯4", async ({ page }) => {
  await openPiano(page);
  const name = page.getByTestId("note-name");
  await expect(name).toHaveCount(0);
  for (const note of ["F♯4", "B4"]) {
    await pressAndHold(page, key(page, note), 0.5);
    await expect(name).toHaveText(note);
    await pause(page, 400);
    await page.mouse.up();
    await expect(name).toHaveCount(0);
  }
});

test("If I press a key, drag the mouse away and let go, the note stops and the key goes dark", async ({
  page,
  sound,
}) => {
  await openPiano(page);
  await pressAndHold(page, key(page, "E4"));
  await pause(page, 500);
  await page.mouse.move(300, 200, { steps: 8 });
  await expect(key(page, "E4")).toHaveAttribute("aria-pressed", "true");
  const released = Date.now();
  await page.mouse.up();
  await expect(key(page, "E4")).toHaveAttribute("aria-pressed", "false");
  await pause(page, 1300);
  const heard = await sound.heard();
  expect(heard.level(released - 300, released - 50)).toBeGreaterThan(-50);
  expect(heard.level(released + 900, released + 1200)).toBeLessThan(-75);
});

test.describe("while the piano sounds are loading", () => {
  test.use({ expectedProblems: [/Failed to load resource/] });

  test("While the piano sounds are loading, I see that Armonic is getting ready. If loading fails, I see a message and can try again", async ({
    page,
    sound,
  }) => {
    let letThemThrough = () => {};
    const permission = new Promise<void>((resolve) => {
      letThemThrough = resolve;
    });
    await page.route("**/piano/**", async (route) => {
      await permission;
      await route.abort();
    });
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText("Getting the piano ready…");
    await expect(page.getByRole("progressbar")).toBeVisible();
    await expect(key(page, "C4")).toBeDisabled();
    await pause(page, 500);

    letThemThrough();
    await expect(page.getByRole("alert")).toContainText("couldn't be loaded");
    await expect(key(page, "C4")).toBeDisabled();
    await pause(page, 500);

    await page.unroute("**/piano/**");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(key(page, "C4")).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await pressAndHold(page, key(page, "C4"));
    await pause(page, 600);
    await page.mouse.up();
    const heard = await sound.heard();
    const pressed = heard.presses.at(-1) ?? Number.NaN;
    expect(heard.level(pressed + 100, pressed + 500)).toBeGreaterThan(-50);
  });
});

test("The piano works without contacting any website other than my own Armonic", async ({
  page,
  sound,
  baseURL,
}) => {
  const contacted = new Set<string>();
  page.on("request", (request) => contacted.add(new URL(request.url()).origin));
  await page.route(
    (url) => url.protocol.startsWith("http") && url.origin !== new URL(baseURL ?? "").origin,
    (route) => route.abort(),
  );
  await openPiano(page);
  await pressAndHold(page, key(page, "G4"));
  await pause(page, 600);
  await page.mouse.up();
  const heard = await sound.heard();
  const pressed = heard.presses[0] ?? Number.NaN;
  expect(heard.level(pressed + 100, pressed + 500)).toBeGreaterThan(-50);
  expect([...contacted].filter((origin) => origin.startsWith("http"))).toEqual([
    new URL(baseURL ?? "").origin,
  ]);
});
