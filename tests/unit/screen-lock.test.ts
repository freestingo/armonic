import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepScreenOn } from "~/screen-lock";

/** Everything that keeps the screen on right now. */
let held: Set<object>;
let page: EventTarget & { visibilityState: string };
let request: () => Promise<{ release: () => Promise<void> }>;
beforeEach(() => {
  held = new Set();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  request = async () => {
    const lock = {
      release: async () => {
        held.delete(lock);
      },
    };
    held.add(lock);
    return lock;
  };
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", { wakeLock: { request: () => request() } });
});
afterEach(() => vi.unstubAllGlobals());
const settle = () => new Promise((over) => setTimeout(over));
async function look(visibilityState: string) {
  page.visibilityState = visibilityState;
  if (visibilityState === "hidden") {
    // Browsers let go of the screen by themselves then.
    held.clear();
  }
  page.dispatchEvent(new Event("visibilitychange"));
  await settle();
}

it("keeps the screen on until nobody needs it any more", async () => {
  const letGo = keepScreenOn();
  await settle();
  expect(held.size).toBe(1);
  letGo();
  await settle();
  expect(held.size).toBe(0);
  await look("visible");
  expect(held.size).toBe(0);
});

it("asks again when someone comes back to the page", async () => {
  const letGo = keepScreenOn();
  await settle();
  await look("hidden");
  expect(held.size).toBe(0);
  await look("visible");
  expect(held.size).toBe(1);
  letGo();
  await settle();
  expect(held.size).toBe(0);
});

it("lets go of a screen that it only gets after that", async () => {
  let arrive = () => {};
  const now = request;
  request = async () => {
    await new Promise<void>((over) => {
      arrive = over;
    });
    return now();
  };
  const letGo = keepScreenOn();
  letGo();
  arrive();
  await settle();
  expect(held.size).toBe(0);
});

it("does without it if the browser refuses, or doesn't know how", async () => {
  request = () => Promise.reject(new Error("The battery is almost empty"));
  keepScreenOn()();
  vi.stubGlobal("navigator", {});
  keepScreenOn()();
  await settle();
});
