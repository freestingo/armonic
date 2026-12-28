import { expect, type Locator, type Page } from "@playwright/test";
import type { Point } from "./fingers";
import { button, keyboard, strip } from "./study-page";

/** What Safari leaves of the screen of an iPhone 13 Pro, and of the smaller iPhone 13 mini. */
export const SIDEWAYS = { width: 750, height: 342 };
export const SMALLER_SIDEWAYS = { width: 712, height: 327 };
/** The whole screen of the largest iPhones. Small windows on a laptop begin right above that. */
export const LARGEST_SIDEWAYS = { width: 956, height: 440 };
export const UPRIGHT = { width: 390, height: 664 };
export const SMALLER_UPRIGHT = { width: 375, height: 629 };
/** For the film: a phone that gets turned has space in it both ways. */
export const BOTH_WAYS = { width: SIDEWAYS.width, height: UPRIGHT.height };

export const notes = (page: Page) => page.getByTestId("notes");
/** Everything in the study view that has to be there, apart from the keys. */
export const BUTTONS = [
  ...["Download", "Stop", "Back five seconds", "Play", "Speed", "Passage begins here"],
  ...["Passage ends here", "Repeat the passage", "Volumes"],
];

export async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("It isn't on the screen");
  }
  return box;
}
export async function middleOf(target: Locator): Promise<Point> {
  const { x, y, width, height } = await boxOf(target);
  return { x: x + width / 2, y: y + height / 2 };
}

/** Everything is on the screen, completely, and there's nothing to scroll. */
export async function expectToFit(page: Page) {
  const more = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    return [scrollWidth - innerWidth, scrollHeight - innerHeight];
  });
  expect(more, "pixels to scroll").toEqual([0, 0]);
  const parts = [
    page.getByRole("link", { name: "Songs" }),
    ...BUTTONS.map((name) => button(page, name)),
    ...[strip(page), notes(page), keyboard(page)],
  ];
  for (const part of parts) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
}

/** The first and the last white key that's completely on the screen, and how many there are. */
export async function whiteKeys(page: Page) {
  const visible = await keyboard(page)
    .locator(".white-key")
    .evaluateAll((all) =>
      all
        .filter((one) => {
          const { left, right } = one.getBoundingClientRect();
          return left > -1 && right < innerWidth + 1;
        })
        .map((one) => one.ariaLabel),
    );
  return { from: visible[0], to: visible.at(-1), count: visible.length };
}
