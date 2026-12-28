import type { Page } from "@playwright/test";

/**
 * Makes it possible to hide the page behind another tab. Playwright keeps every page awake, so
 * this does what browsers do to a hidden one: no more pictures, and timers only once a second.
 */
export async function letTabsHide(page: Page) {
  await page.addInitScript(hideOnRequest);
  const setHidden = (hidden: boolean) =>
    page.evaluate((hidden) => window.setHidden(hidden), hidden);
  return { hide: () => setHidden(true), show: () => setHidden(false) };
}

declare global {
  interface Window {
    setHidden(hidden: boolean): void;
  }
}

/** Runs in the page, before the app's own code. */
function hideOnRequest() {
  let hidden = false;
  const SECOND = 1000;
  const [picture, noPicture] = [requestAnimationFrame, cancelAnimationFrame];
  const [once, notOnce] = [setTimeout, clearTimeout];
  let lastId = 0;

  // Pictures that were asked for while nobody could see them come afterwards.
  const pictures = new Map<number, { draw: FrameRequestCallback; asked: number | undefined }>();
  const ask = (id: number, draw: FrameRequestCallback) =>
    picture((time) => {
      if (hidden) {
        pictures.set(id, { draw, asked: undefined });
      } else {
        pictures.delete(id);
        draw(time);
      }
    });
  window.requestAnimationFrame = (draw) => {
    lastId += 1;
    pictures.set(lastId, { draw, asked: hidden ? undefined : ask(lastId, draw) });
    return lastId;
  };
  window.cancelAnimationFrame = (id) => {
    noPicture(pictures.get(id)?.asked ?? 0);
    pictures.delete(id);
  };

  // While the page is hidden, everything that's due happens together, at every full second.
  const timers = new Map<number, number>();
  const start = (id: number, action: () => void, wait: number, repeats: boolean) => {
    const untilSecond = () => SECOND - (performance.now() % SECOND);
    const run = () => {
      if (hidden && performance.now() % SECOND > 30) {
        timers.set(id, once(run, untilSecond()) as unknown as number);
        return;
      }
      timers.delete(id);
      if (repeats) {
        start(id, action, wait, repeats);
      }
      action();
    };
    timers.set(id, once(run, wait) as unknown as number);
  };
  const timer =
    (repeats: boolean) =>
    (action: TimerHandler, wait = 0, ...more: unknown[]) => {
      lastId += 1;
      start(lastId, () => (action as (...all: unknown[]) => void)(...more), wait, repeats);
      return lastId;
    };
  const stop = (id?: number) => {
    notOnce(timers.get(id ?? 0));
    timers.delete(id ?? 0);
  };
  Object.assign(window, {
    setTimeout: timer(false),
    setInterval: timer(true),
    clearTimeout: stop,
    clearInterval: stop,
  });

  const define = (name: string, get: () => unknown) =>
    Object.defineProperty(document, name, { get });
  define("hidden", () => hidden);
  define("visibilityState", () => (hidden ? "hidden" : "visible"));
  window.setHidden = (next) => {
    hidden = next;
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    if (!hidden) {
      for (const [id, { draw, asked }] of pictures) {
        if (asked === undefined) {
          pictures.set(id, { draw, asked: ask(id, draw) });
        }
      }
    }
  };
}
