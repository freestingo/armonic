import type { Page } from "@playwright/test";

export type Point = { x: number; y: number };

/**
 * Fingers on the screen of a phone. Playwright can only tap with one of them, so this tells the
 * browser directly where they are. Each finger has a number.
 */
export async function touchScreen(page: Page) {
  const browser = await page.context().newCDPSession(page);
  const down = new Map<number, Point>();
  const tell = (type: "touchStart" | "touchMove" | "touchEnd", fingers = [...down]) =>
    browser.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: fingers.map(([id, point]) => ({ id, ...point })),
    });

  const screen = {
    async press(finger: number, point: Point) {
      down.set(finger, point);
      await tell("touchStart");
    },

    /** Moves some of the fingers at the same time, in small steps like real ones. */
    async slide(to: Record<number, Point>, steps = 10) {
      const from = new Map(down);
      for (let step = 1; step <= steps; step++) {
        for (const [finger, end] of Object.entries(to)) {
          const start = from.get(Number(finger)) ?? end;
          const at = (a: number, b: number) => a + ((b - a) * step) / steps;
          down.set(Number(finger), { x: at(start.x, end.x), y: at(start.y, end.y) });
        }
        await tell("touchMove");
        await page.waitForTimeout(16);
      }
    },

    async lift(finger: number) {
      // Here, the browser only wants to hear about the finger that goes up.
      await tell(
        "touchEnd",
        [...down].filter(([id]) => id === finger),
      );
      down.delete(finger);
    },

    async tap(point: Point) {
      await screen.press(0, point);
      await page.waitForTimeout(60);
      await screen.lift(0);
    },
  };
  return screen;
}
