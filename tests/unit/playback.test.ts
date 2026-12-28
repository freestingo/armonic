import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heardTime } from "~/audio/clock";
import type { Passage } from "~/audio/recording";
import type { Bookmark } from "~/music/bookmark";
import { lightsAt } from "~/music/key-lights";
import type { Music } from "~/music/midi";
import { Playback } from "~/music/playback";
import type { Piano } from "~/piano/piano";

/** The browser's audio clock. What it prepares is heard 0.1 seconds later. */
const LATENCY = 0.1;
class FakeClock extends EventTarget {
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
      silence: (when = performance.now() / 1000) => {
        note.silenced = when;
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

/** The recording that belongs to the notes. It's completely there, unless the test says otherwise. */
class FakeRecording {
  readyUntil = (_place: number) => Number.POSITIVE_INFINITY;
  readonly played: { from: number; place: number }[] = [];
  readonly speeds: number[] = [];
  stops = 0;
  isPlaying = false;
  followed = 0;
  needed: Passage | undefined;
  #listener = () => {};
  play(from: number, place: number, speed: number) {
    this.played.push({ from, place });
    this.speeds.push(speed);
    this.isPlaying = true;
  }
  stop() {
    this.stops++;
    this.isPlaying = false;
  }
  follow(place: number, passage?: Passage) {
    this.followed = place;
    this.needed = passage;
  }
  subscribe = (listener: () => void) => {
    this.#listener = listener;
    return () => {};
  };
  /** There's sound until this place, and the song hears about it at once. */
  arrive(until: number) {
    this.readyUntil = () => until;
    this.#listener();
  }
}

let playback: Playback;
let recording: FakeRecording;
let clock: FakeClock;
/** The browser puts its sound to sleep, or wakes it up. */
const turnClock = (state: string) => {
  clock.state = state;
  clock.dispatchEvent(new Event("statechange"));
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setInterval", "clearInterval"] });
  vi.advanceTimersByTime(1000);
  struck = [];
  recording = new FakeRecording();
  clock = new FakeClock();
  playback = new Playback(music, 10, clock as unknown as AudioContext, recording);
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
    expect([playback.state, playback.place]).toEqual(["paused", 10]);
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
    expect(playback.state).toBe("playing");
    expect(keys()).toEqual([72]);
    playback.jumpTo(-5);
    expect(playback.place).toBe(0);
    playback.jumpTo(99);
    expect([playback.place, playback.state]).toEqual([10, "paused"]);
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

describe("another speed", () => {
  it("applies to the notes, the recording and the place", () => {
    playback.changeSpeed(0.5);
    playback.play(piano);
    const from = struck[0]?.at ?? 0;
    pass(4);
    expect(struck.map(({ key, at }) => [key, at - from])).toEqual([
      [60, 0],
      [64, expect.closeTo(2)],
    ]);
    expect(struck.map(({ released = 0 }) => released - from)).toEqual(
      [2, 10].map((v) => expect.closeTo(v)),
    );
    expect(recording.speeds).toEqual([0.5]);
    expect(playback.place).toBeCloseTo((4 - 0.05 - LATENCY) / 2);
    // Something that goes on in the middle has rung for longer than at the usual speed.
    playback.jumpTo(3);
    expect(struck.at(-1)).toMatchObject({ key: 64, since: 4 });
  });

  it("can change while the song plays, and then nothing stops or jumps", () => {
    playback.play(piano);
    pass(2.5);
    const [{ stops }, { place }] = [recording, playback];
    playback.changeSpeed(2);
    expect(playback.place).toBeCloseTo(place);
    expect(recording.stops).toBe(stops);
    const now = performance.now() / 1000;
    const { from = 0 } = recording.played.at(-1) ?? {};
    expect(from).toBeCloseTo(now + 0.15);
    expect([recording.played.at(-1)?.place, recording.speeds.at(-1)]).toEqual([
      expect.closeTo(2.6),
      2,
    ]);
    // The E goes on ringing, but falls silent earlier. The G hadn't begun, so it's planned again.
    const [, e, planned, again] = struck;
    expect(e).toMatchObject({ key: 64, released: expect.closeTo(from + 1.2) });
    expect(e?.silenced).toBeUndefined();
    expect(planned).toMatchObject({ key: 67, silenced: now });
    expect(again).toMatchObject({ key: 67, at: expect.closeTo(from + 0.7) });
    pass(1.25);
    expect(playback.place).toBeCloseTo(2.6 + 2 * (1.25 - 0.15 - LATENCY));
    expect(keys()).toEqual([60, 64, 67, 67, 72]);
  });

  it("needs more of the recording if the song is faster", () => {
    recording.readyUntil = () => 3;
    playback.changeSpeed(2);
    playback.play(piano);
    expect(playback.state).toBe("waiting");
    playback.changeSpeed(1);
    expect(playback.state).toBe("playing");
  });
});

describe("a passage", () => {
  function mark(from: number, to: number) {
    playback.jumpTo(from);
    playback.markBeginning();
    playback.jumpTo(to);
    playback.markEnd();
  }
  const long = 3;

  it("repeats in rhythm, with all of its notes and the recording", () => {
    mark(1, 4);
    expect([playback.marks, playback.repeats]).toEqual([
      { start: expect.closeTo(0.97), end: expect.closeTo(3.97) },
      true,
    ]);
    // The song was at the end of it, so it goes back to its beginning.
    expect(playback.place).toBeCloseTo(0.97);
    playback.play(piano);
    const [{ from = 0 } = {}] = recording.played;
    pass(9);
    const times = [0, 1, 2, 3].map((i) => i * long);
    expect(recording.played).toEqual(
      times.map((time) => ({ from: expect.closeTo(from + time), place: expect.closeTo(0.97) })),
    );
    const e = struck.filter(({ key }) => key === 64);
    expect(e.map(({ at }) => at - from)).toEqual(times.map((time) => expect.closeTo(time + 0.03)));
    // It would ring until 5 s, but the passage begins again before that.
    expect(e.slice(0, 3).map(({ silenced = 0 }) => silenced - from)).toEqual(
      times.slice(1).map((time) => expect.closeTo(time)),
    );
    expect(keys()).not.toContain(67);
    expect(playback.place).toBeCloseTo(0.97 + ((9 - 0.05 - LATENCY) % long));
    expect(recording.stops).toBe(3);
  });

  it("lets the song go on once it doesn't repeat any more", () => {
    mark(1, 4);
    playback.play(piano);
    const [{ from = 0 } = {}] = recording.played;
    pass(2);
    playback.repeat(false);
    pass(2);
    expect(playback.place).toBeCloseTo(0.97 + 4 - 0.05 - LATENCY);
    const sounding = struck.filter(({ silenced = 0, released = 0 }) => !(silenced > released));
    expect(sounding.map(({ key, at }) => [key, at - from]).slice(-1)).toEqual([
      [67, expect.closeTo(3.03)],
    ]);
    expect(struck.find(({ key }) => key === 64)?.released).toBeCloseTo(from + 5 - 0.97);
    expect([playback.repeats, playback.marks.end]).toEqual([false, expect.closeTo(3.97)]);
  });

  it("begins again without a gap when its end is marked while the song plays", () => {
    playback.jumpTo(1);
    playback.markBeginning();
    playback.play(piano);
    pass(3.2);
    const { stops } = recording;
    playback.markEnd();
    expect(recording.played.at(-1)).toEqual({
      from: expect.closeTo(performance.now() / 1000 + 0.15),
      place: expect.closeTo(0.97),
    });
    expect(recording.stops).toBe(stops);
    pass(0.35);
    expect(playback.place).toBeCloseTo(0.97 + 0.35 - 0.15 - LATENCY);
  });

  it("is left by jumping out of it, and Stop goes back to its beginning", () => {
    mark(1, 4);
    playback.play(piano);
    playback.jumpTo(6);
    pass(1);
    expect(playback.place).toBeCloseTo(7 - 0.05 - LATENCY);
    playback.stop();
    expect([playback.state, playback.place]).toEqual(["paused", expect.closeTo(0.97)]);
    playback.repeat(false);
    playback.stop();
    expect(playback.place).toBe(0);
  });

  it("waits for its beginning if that isn't there when its end gets marked", () => {
    playback.jumpTo(1);
    playback.markBeginning();
    playback.play(piano);
    pass(3.2);
    recording.readyUntil = (place) => (place < 3 ? place : Number.POSITIVE_INFINITY);
    playback.markEnd();
    // Otherwise, only the notes would play at first.
    expect([playback.state, playback.place]).toEqual(["waiting", expect.closeTo(0.97)]);
    expect(recording.isPlaying).toBe(false);
    recording.arrive(3.97);
    expect(playback.state).toBe("playing");
    expect(recording.played.at(-1)?.place).toBeCloseTo(0.97);
    pass(3);
    expect(playback.place).toBeCloseTo(0.97 + ((3 - 0.05 - LATENCY) % long));
  });

  it("has its beginning ready from the moment when that gets marked", () => {
    const beginning = { start: expect.closeTo(0.97), end: Number.POSITIVE_INFINITY };
    playback.jumpTo(1);
    expect(recording.needed).toBeUndefined();
    playback.play(piano);
    playback.markBeginning();
    pass(0.3);
    expect(recording.needed).toEqual(beginning);
    pass(2.9);
    playback.markEnd();
    pass(0.3);
    expect(recording.needed).toEqual({ ...beginning, end: expect.closeTo(3.97) });
    playback.repeat(false);
    pass(0.3);
    expect(recording.needed).toEqual(beginning);
  });

  it("also waits for its beginning before it begins again", () => {
    mark(1, 4);
    playback.jumpTo(3.5);
    recording.readyUntil = (place) => (place < 3 ? place : Number.POSITIVE_INFINITY);
    playback.play(piano);
    expect(playback.state).toBe("waiting");
    recording.arrive(3.97);
    expect(playback.state).toBe("playing");
  });

  it("may end with the song", () => {
    mark(8, 10);
    playback.play(piano);
    pass(5);
    expect(playback.state).toBe("playing");
    expect(playback.place).toBeCloseTo(7.97 + ((5 - 0.05 - LATENCY) % 2.03));
  });
});

describe("the recording that belongs to the notes", () => {
  it("begins at the same moment and at the same place, also after a jump", () => {
    playback.play(piano);
    expect(recording.played).toEqual([{ from: struck[0]?.at, place: 0 }]);
    pass(1);
    struck = [];
    playback.jumpTo(4);
    const [note] = struck.filter(({ key }) => key === 67);
    expect(recording.played.at(-1)).toEqual({ from: note?.at, place: 4 });
    playback.pause();
    expect(recording.isPlaying).toBe(false);
  });

  it("is followed all the time, so that it can load what comes next", () => {
    playback.jumpTo(3);
    expect(recording.followed).toBe(3);
    playback.play(piano);
    pass(2);
    expect(recording.followed).toBeCloseTo(5, 0);
  });

  it("makes the song wait until enough of it is there", () => {
    recording.readyUntil = (place) => place;
    playback.play(piano);
    pass(3);
    expect([playback.state, playback.place, struck.length]).toEqual(["waiting", 0, 0]);
    recording.arrive(1);
    expect(playback.state).toBe("waiting");
    recording.arrive(3);
    expect(playback.state).toBe("playing");
    expect(keys()).toEqual([60, 64]);
  });

  it("stops the song before the sound runs out, and lets it go on from there", () => {
    const listener = vi.fn();
    recording.readyUntil = () => 6;
    playback.play(piano);
    playback.subscribe(listener);
    pass(4.25);
    expect(playback.state).toBe("playing");
    pass(1);
    expect([playback.state, recording.isPlaying]).toEqual(["waiting", false]);
    expect(listener).toHaveBeenCalledTimes(1);
    const { place } = playback;
    expect(place).toBeGreaterThan(4);
    expect(place).toBeLessThan(5);
    // The notes don't go on alone.
    expect(struck.filter(({ silenced }) => silenced !== undefined).length).toBeGreaterThan(0);
    pass(60);
    expect(playback.place).toBe(place);
    recording.arrive(Number.POSITIVE_INFINITY);
    expect(playback.state).toBe("playing");
    expect(recording.played.at(-1)?.place).toBe(place);
  });

  it("notices that in time, also if a hidden page only looks once a second", () => {
    const every = globalThis.setInterval;
    vi.stubGlobal("setInterval", (look: () => void) => every(look, 1000));
    recording.readyUntil = () => 6;
    playback.play(piano);
    pass(7);
    vi.unstubAllGlobals();
    expect(playback.state).toBe("waiting");
    expect(playback.place).toBeLessThan(6);
  });

  it("can be paused while it waits, and then doesn't start by itself", () => {
    recording.readyUntil = (place) => place;
    playback.play(piano);
    playback.pause();
    recording.arrive(Number.POSITIVE_INFINITY);
    pass(3);
    expect([playback.state, playback.place]).toEqual(["paused", 0]);
    playback.play(piano);
    expect(playback.state).toBe("playing");
  });
});

describe("a bookmark", () => {
  const open = (bookmark: Bookmark) =>
    new Playback(music, 10, clock as unknown as AudioContext, recording, bookmark);

  it("opens the song at the same place, with the same speed and passage", () => {
    playback.changeSpeed(0.5);
    playback.jumpTo(2);
    playback.markBeginning();
    playback.jumpTo(4);
    playback.markEnd();
    playback.jumpTo(3);
    const { bookmark } = playback;
    const again = open(bookmark);
    expect(again.bookmark).toEqual(bookmark);
    expect(again).toMatchObject({ state: "paused", place: 3, speed: 0.5, repeats: true });
    // The recording loads this place first, and the beginning of the passage.
    expect([recording.followed, recording.needed]).toEqual([3, bookmark.marks]);
    struck = [];
    again.play(piano);
    // First the rest of the passage, and then the whole passage again
    expect(recording.played.map(({ place }) => place)).toEqual([3, bookmark.marks.start]);
    expect(recording.speeds).toEqual([0.5, 0.5]);
  });

  it("never leads out of the song, or into a passage without an end", () => {
    const again = open({ place: 99, speed: 1, marks: { start: 2 }, repeats: true });
    expect([again.place, again.repeats]).toEqual([10, false]);
  });
});

describe("a sound that sleeps", () => {
  it("holds up the song until it's awake", () => {
    turnClock("suspended");
    const listener = vi.fn();
    playback.subscribe(listener);
    playback.play(piano);
    pass(3);
    expect([playback.state, playback.place, struck.length]).toEqual(["waiting", 0, 0]);
    turnClock("interrupted");
    expect(playback.state).toBe("waiting");
    turnClock("running");
    expect(playback.state).toBe("playing");
    expect(keys()).toEqual([60, 64]);
    // Once for the click, and once for the beginning
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("doesn't start a song that nobody wants to hear any more", () => {
    turnClock("suspended");
    playback.play(piano);
    playback.pause();
    turnClock("running");
    expect([playback.state, struck.length]).toEqual(["paused", 0]);
  });

  it("still has to wait for the recording after that", () => {
    recording.readyUntil = () => 0;
    turnClock("suspended");
    playback.play(piano);
    turnClock("running");
    expect(playback.state).toBe("waiting");
    recording.arrive(5);
    expect(playback.state).toBe("playing");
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

  it("never goes back, also if the browser corrects itself", () => {
    let contextTime = 5;
    const clock = {
      ...{ currentTime: 20, state: "running" },
      getOutputTimestamp: () => ({ contextTime, performanceTime: performance.now() }),
    } as unknown as AudioContext;
    expect(heardTime(clock)).toBe(5);
    contextTime = 4.9996;
    expect(heardTime(clock)).toBe(5);
    contextTime = 5.0001;
    expect(heardTime(clock)).toBe(5.0001);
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
