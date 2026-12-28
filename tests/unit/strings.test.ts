import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Piano } from "~/piano/piano";
import { FakeParam } from "./fake-param";

let clock: { currentTime: number; state: string; decodeAudioData: () => Promise<object> };
let volume: FakeParam;
let source: { begins: number; ends: number };
let piano: Piano;
/** Without that, nobody can hear the note, whatever its volume is. */
let isConnected: boolean;
beforeEach(async () => {
  clock = { currentTime: 1, state: "running", decodeAudioData: async () => ({}) };
  isConnected = true;
  vi.stubGlobal("fetch", async () => new Response("sound"));
  vi.stubGlobal(
    "GainNode",
    class {
      gain: FakeParam;
      constructor(_context: unknown, { gain }: { gain: number }) {
        this.gain = volume = new FakeParam(gain);
      }
      connect = () => {};
      disconnect = () => {
        isConnected = false;
      };
    },
  );
  vi.stubGlobal(
    "AudioBufferSourceNode",
    class {
      begins = 0;
      ends = Number.POSITIVE_INFINITY;
      constructor() {
        source = this;
      }
      connect = (next: object) => next;
      start(at: number) {
        this.begins = at;
      }
      stop(at = 0) {
        this.ends = at;
      }
    },
  );
  const context = clock as unknown as BaseAudioContext;
  piano = await Piano.load({ context, output: {} as AudioNode });
});
afterEach(() => vi.unstubAllGlobals());

/** How loud the note is at a moment, compared with its full volume. */
function loudness(at: number) {
  const isSilent = !isConnected || at < source.begins || at >= source.ends;
  return isSilent ? 0 : volume.at(at) / loudest;
}
let loudest = 1;
function press(plan: { at?: number; since?: number } = { at: 2 }) {
  const note = piano.press(60, 80, plan);
  loudest = plan.since ? volume.at(100) : volume.at(source.begins);
  return note;
}

describe("a note on the piano", () => {
  it("begins and ends at the planned moments", () => {
    press().release(3);
    expect([1.9, 2, 2.9].map(loudness)).toEqual([0, 1, 1]);
    expect(loudness(3.1)).toBeLessThan(0.5);
    expect(loudness(3.1)).toBeGreaterThan(0.1);
    expect(loudness(3.7)).toBe(0);
  });

  it("can be released later or earlier than planned, until that happens", () => {
    const note = press();
    note.release(3);
    clock.currentTime = 2.5;
    note.release(4);
    expect(loudness(3.9)).toBe(1);
    note.release(3.2);
    expect(loudness(3.1)).toBe(1);
    expect(loudness(3.6)).toBeLessThan(0.02);
    clock.currentTime = 3.3;
    const dying = loudness(3.4);
    note.release(5);
    expect(loudness(3.4)).toBe(dying);
  });

  it("falls silent at a planned moment, unless the plan changes before", () => {
    const note = press();
    note.release(5);
    note.silence(3);
    expect(loudness(2.99)).toBe(1);
    expect(loudness(3.06)).toBeLessThan(0.02);
    clock.currentTime = 2.9;
    note.release(4);
    expect(loudness(3.9)).toBe(1);
    expect(loudness(4.6)).toBeLessThan(0.01);
  });

  it("falls silent soon if there's no plan, also while it's dying away", () => {
    const note = press();
    note.release(3);
    clock.currentTime = 3.05;
    note.silence();
    expect(loudness(3.05)).toBeGreaterThan(0.4);
    expect(loudness(3.15)).toBeLessThan(0.01);
  });

  it("never begins if it's silenced before that", () => {
    const note = press();
    note.release(3);
    note.silence();
    expect(source.ends).toBeLessThanOrEqual(source.begins);
  });

  it("appears gently if it goes on in the middle, whenever it's released", () => {
    const note = press({ at: 2, since: 1.5 });
    note.release(3);
    note.release(3.5);
    expect(loudness(2)).toBe(0);
    expect(loudness(2.1)).toBeGreaterThan(0.99);
    expect(loudness(3.4)).toBeGreaterThan(0.99);
  });

  it("is over at once if the clock stands still, and doesn't come back when it goes on", () => {
    const note = press();
    clock.currentTime = 2.5;
    expect(loudness(2.5)).toBe(1);
    clock.state = "interrupted";
    note.silence();
    expect([2.5, 2.51, 3].map(loudness)).toEqual([0, 0, 0]);
  });
});
