import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heardTime } from "~/audio/clock";
import { lightsAt } from "~/music/key-lights";
import type { Music } from "~/music/midi";
import { Playback } from "~/music/playback";
import type { Piano } from "~/piano/piano";

/** The browser's audio clock. What it prepares is heard 0.1 seconds later. */
const LATENCY = 0.1;
class FakeClock {
  state = "running";
  get currentTime() {
    return performance.now() / 1000;
  }
  getOutputTimestamp() {
    return { contextTime: this.currentTime - LATENCY, performanceTime: performance.now() };
  }
}

type Struck = { key: number; at: number; since: number; released?: number; silenced?: number };
let struck: Struck[];
const piano = {
  press(key: number, _velocity: number, { at = 0, since = 0 } = {}) {
    const note: Struck = { key, at, since };
    struck.push(note);
    return {
      release: (when: number) => {
        note.released = when;
      },
      silence: () => {
        note.silenced = performance.now() / 1000;
      },
    };
  },
} as unknown as Piano;

const note = (key: number, start: number, end: number, silent = end) => ({
  ...{ key, velocity: 80, start, end, silent },
});
const music: Music = {
  notes: [note(60, 0, 1), note(64, 1, 2, 5), note(67, 4, 4.5), note(72, 8, 9)],
  pedal: [{ start: 1.5, end: 5 }],
};

let playback: Playback;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setInterval", "clearInterval"] });
  vi.advanceTimersByTime(1000);
  struck = [];
  playback = new Playback(music, 10, new FakeClock() as unknown as AudioContext);
});
afterEach(() => vi.useRealTimers());
const pass = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);
const keys = () => struck.map(({ key }) => key);

describe("playing a song", () => {
  it("hands over every note ahead of time, for exactly the right moment", () => {
    playback.play(piano);
    // The first notes follow at once, and the others when they're two seconds away.
    expect(keys()).toEqual([60, 64]);
    pass(2.5);
    expect(keys()).toEqual([60, 64, 67]);
    pass(4);
    expect(keys()).toEqual([60, 64, 67, 72]);
    const [first] = struck;
    expect(first?.at).toBeGreaterThan(1);
    expect(struck.map(({ at }) => at - (first?.at ?? 0))).toEqual([
      0,
      expect.closeTo(1),
      expect.closeTo(4),
      expect.closeTo(8),
    ]);
    // Each one ends when its string falls silent, and not when its key is let go.
    expect(struck.map(({ released = 0 }) => released - (first?.at ?? 0))).toEqual([
      expect.closeTo(1),
      expect.closeTo(5),
      expect.closeTo(4.5),
      expect.closeTo(9),
    ]);
  });

  it("knows the place that can be heard, not the one that's being prepared", () => {
    playback.play(piano);
    const [first] = struck;
    expect(playback.place).toBe(0);
    pass((first?.at ?? 0) - 1);
    expect(playback.place).toBe(0);
    pass(LATENCY + 3);
    expect(playback.place).toBeCloseTo(3);
  });

  it("stops at the end, and starts from the beginning after that", () => {
    playback.play(piano);
    pass(11);
    expect([playback.playing, playback.place]).toEqual([false, 10]);
    struck = [];
    playback.play(piano);
    expect(playback.place).toBe(0);
    expect(keys()).toEqual([60, 64]);
  });

  it("tells when it starts, stops or jumps, and until nobody listens any more", () => {
    const listener = vi.fn();
    const leave = playback.subscribe(listener);
    playback.play(piano);
    pass(3);
    expect(listener).toHaveBeenCalledTimes(1);
    playback.jumpTo(1);
    playback.pause();
    expect(listener).toHaveBeenCalledTimes(3);
    leave();
    playback.jumpTo(2);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("pausing and jumping", () => {
  it("silences everything, also the notes that haven't begun yet", () => {
    playback.play(piano);
    pass(2.5);
    playback.pause();
    expect(keys()).toEqual([60, 64, 67]);
    // The first one is over for so long that nobody has to silence it.
    expect(struck.slice(1).every(({ silenced }) => silenced === 3.5)).toBe(true);
    const { place } = playback;
    pass(5);
    expect([playback.place, struck.length]).toEqual([place, 3]);
  });

  it("goes on in the middle of the notes that still ring at that place", () => {
    playback.jumpTo(3);
    playback.play(piano);
    const [ringing, next] = struck;
    // The key of the E was let go at 2 seconds, but the pedal is down until 5.
    expect(ringing).toMatchObject({ key: 64, since: 2 });
    expect((ringing?.released ?? 0) - (ringing?.at ?? 0)).toBeCloseTo(2);
    expect(next).toMatchObject({ key: 67, since: 0 });
    expect((next?.at ?? 0) - (ringing?.at ?? 0)).toBeCloseTo(1);
  });

  it("keeps playing after a jump, and never leaves the song", () => {
    playback.play(piano);
    pass(1);
    struck = [];
    playback.jumpTo(7.5);
    expect(playback.playing).toBe(true);
    expect(keys()).toEqual([72]);
    playback.jumpTo(-5);
    expect(playback.place).toBe(0);
    playback.jumpTo(99);
    expect([playback.place, playback.playing]).toEqual([10, false]);
  });

  it("can be repeated often without playing anything twice", () => {
    playback.play(piano);
    for (const place of [2, 3, 6, 7]) {
      playback.jumpTo(place);
    }
    const sounding = struck.filter(({ silenced }) => silenced === undefined);
    expect(sounding.map(({ key }) => key)).toEqual([72]);
  });
});

describe("the moment that can be heard", () => {
  const heardOn = (clock: object) =>
    heardTime({ currentTime: 20, state: "running", ...clock } as unknown as AudioContext);
  const at = (contextTime: number) => {
    const timestamp = { contextTime, performanceTime: performance.now() };
    return () => timestamp;
  };

  it("goes on evenly between two answers of the browser", () => {
    const getOutputTimestamp = at(5);
    pass(3);
    expect(heardOn({ getOutputTimestamp })).toBeCloseTo(8);
  });

  it("stands still while the sound is asleep", () => {
    const getOutputTimestamp = at(5);
    pass(3);
    expect(heardOn({ getOutputTimestamp, state: "suspended" })).toBe(5);
  });

  it("is never ahead of what the browser has prepared, also right after waking up", () => {
    const getOutputTimestamp = at(5);
    pass(60);
    expect(heardOn({ getOutputTimestamp, currentTime: 5.05 })).toBe(5.05);
  });

  it("is the beginning as long as nothing has been played", () => {
    expect(heardOn({ getOutputTimestamp: () => ({}) })).toBe(0);
  });
});

describe("the lights on the keys", () => {
  const at = (place: number) => Object.fromEntries(lightsAt(music, place));

  it("show which keys are held, and which only ring", () => {
    expect(at(0.5)).toEqual({ 60: "held" });
    expect(at(1)).toEqual({ 64: "held" });
    expect(at(3)).toEqual({ 64: "ringing" });
    expect(at(4.2)).toEqual({ 64: "ringing", 67: "held" });
    expect(at(6)).toEqual({});
  });

  it("follow the latest note if a key is struck again", () => {
    const twice: Music = { notes: [note(60, 0, 1, 2), note(60, 2, 3, 4)], pedal: [] };
    expect(Object.fromEntries(lightsAt(twice, 1.5))).toEqual({ 60: "ringing" });
    expect(Object.fromEntries(lightsAt(twice, 2.5))).toEqual({ 60: "held" });
  });
});
