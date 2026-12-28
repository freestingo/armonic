import type { Page } from "@playwright/test";
import { FILMING } from "./film";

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
  /** The film wouldn't show the fingers otherwise. */
  const show = async () => {
    if (FILMING) {
      await page.evaluate(drawFingers, [...down.values()]);
    }
  };

  const screen = {
    async press(finger: number, point: Point) {
      down.set(finger, point);
      await tell("touchStart");
      await show();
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
        await show();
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
      await show();
    },

    async tap(point: Point) {
      await screen.press(0, point);
      await page.waitForTimeout(60);
      await screen.lift(0);
    },
  };
  return screen;
}

/** Runs in the page, and draws a circle around each of these points. */
function drawFingers(fingers: Point[]) {
  const id = "fingers-in-the-film";
  const hand = document.getElementById(id) ?? document.createElement("div");
  hand.id = id;
  hand.style.cssText = "position: fixed; inset: 0; z-index: 9999; pointer-events: none";
  hand.replaceChildren(
    ...fingers.map(({ x, y }) => {
      const finger = document.createElement("div");
      finger.style.cssText = `position: absolute; left: ${x - 20}px; top: ${y - 20}px; width: 40px;
        height: 40px; border: 3px solid white; border-radius: 50%; background: rgb(0 0 0 / 0.35);
        box-shadow: 0 0 6px rgb(0 0 0 / 0.5)`;
      return finger;
    }),
  );
  document.documentElement.append(hand);
}
