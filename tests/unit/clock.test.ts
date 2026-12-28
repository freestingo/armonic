import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("wakes the sound up with a touch, but leaves it alone while it's awake", async () => {
  let state = "";
  const resume = vi.fn(async () => {});
  vi.stubGlobal(
    "AudioContext",
    class {
      resume = resume;
      get state() {
        return state;
      }
    },
  );
  vi.stubGlobal("window", new EventTarget());
  const { audioClock } = await import("~/audio/clock");
  audioClock();
  const wakeUpsWhile = (now: string) => {
    state = now;
    resume.mockClear();
    window.dispatchEvent(new Event("pointerdown"));
    return resume.mock.calls.length;
  };
  expect(wakeUpsWhile("suspended")).toBe(1);
  expect(wakeUpsWhile("running")).toBe(0);
  // Safari's word for it after a call, or after someone comes back from another app.
  expect(wakeUpsWhile("interrupted")).toBe(1);
});
