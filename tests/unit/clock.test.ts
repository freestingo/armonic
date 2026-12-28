import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let clock: FakeClock;
/** What was asked for before there was any sound. */
let kind: string | undefined;
let page: EventTarget & { visibilityState: string };
let isHandheld: boolean;

class FakeClock extends EventTarget {
  state = "suspended";
  resume = vi.fn(async () => {});
  suspend = vi.fn(async () => this.turn("suspended"));
  constructor() {
    super();
    clock = this;
    kind = navigator.audioSession?.type;
  }
  turn(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  isHandheld = true;
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const matchMedia = () => ({ matches: isHandheld });
  vi.stubGlobal("window", Object.assign(new EventTarget(), { matchMedia }));
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", { audioSession: { type: "auto" } });
  vi.stubGlobal("AudioContext", FakeClock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const touch = () => window.dispatchEvent(new Event("pointerdown"));
function look(visibilityState: string) {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event("visibilitychange"));
}
/** Starts the sound, and returns what gets called when nobody hears it any more. */
async function play() {
  const { audioClock, whenSilenced } = await import("~/audio/clock");
  audioClock();
  const stop = vi.fn();
  return { stop, leave: whenSilenced(stop) };
}

it("wakes the sound up with a touch, but leaves it alone while it's awake", async () => {
  await play();
  const wakeUpsWhile = (now: string) => {
    clock.state = now;
    clock.resume.mockClear();
    touch();
    return clock.resume.mock.calls.length;
  };
  expect(wakeUpsWhile("suspended")).toBe(1);
  expect(wakeUpsWhile("running")).toBe(0);
  // Safari's word for it after a call, or after someone comes back from another app.
  expect(wakeUpsWhile("interrupted")).toBe(1);
});

it("asks for sound in silent mode before there's any, and does without it in other browsers", async () => {
  await play();
  expect(kind).toBe("playback");
  vi.resetModules();
  vi.stubGlobal("navigator", {});
  await play();
  expect(kind).toBeUndefined();
});

describe("when nobody hears it any more", () => {
  it("stops everything at once during a call, and doesn't let the phone wake the sound up", async () => {
    const { stop } = await play();
    clock.turn("running");
    expect(stop).not.toHaveBeenCalled();
    clock.turn("interrupted");
    expect(stop).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(clock.suspend).toHaveBeenCalledTimes(1);
  });

  it("stops everything when the phone is locked, and sleeps once the last notes are over", async () => {
    const { stop } = await play();
    clock.turn("running");
    look("hidden");
    expect(stop).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(clock.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(clock.state).toBe("suspended");
    look("visible");
    expect(clock.resume).not.toHaveBeenCalled();
    touch();
    expect(clock.resume).toHaveBeenCalledTimes(1);
  });

  it("stays awake if someone is back before it has fallen asleep", async () => {
    await play();
    clock.turn("running");
    look("hidden");
    look("visible");
    touch();
    vi.advanceTimersByTime(5000);
    expect(clock.suspend).not.toHaveBeenCalled();
  });

  it("goes on behind another tab on a laptop", async () => {
    isHandheld = false;
    const { stop } = await play();
    clock.turn("running");
    look("hidden");
    vi.advanceTimersByTime(5000);
    expect([stop.mock.calls.length, clock.suspend.mock.calls.length]).toEqual([0, 0]);
  });

  it("isn't mistaken for a sound that hasn't woken up yet", async () => {
    const { stop } = await play();
    // Safari does that on the way from one to the other.
    clock.turn("interrupted");
    clock.turn("suspended");
    clock.turn("running");
    expect(stop).not.toHaveBeenCalled();
  });

  it("leaves alone what has nothing to play any more", async () => {
    const { stop, leave } = await play();
    clock.turn("running");
    leave();
    clock.turn("interrupted");
    expect(stop).not.toHaveBeenCalled();
  });
});
