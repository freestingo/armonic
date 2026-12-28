import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TapeMessage } from "~/audio/processors";
import { Recording, sparingSupply } from "~/audio/recording";

/** A song of 100 seconds, in pieces of three seconds. */
const ABOUT = { rate: 1000, samples: 100_000, perPiece: 3000 };

let told: TapeMessage[];
let asked: string[];
let answer: (address: string) => Response | Promise<Response>;
let recording: Recording;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  [told, asked] = [[], []];
  answer = () => new Response("sound");
  vi.stubGlobal("fetch", async (address: string) => {
    asked.push(address);
    return answer(address);
  });
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port = { postMessage: (message: TapeMessage) => told.push(message) };
      connect() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData = async () => ({
        numberOfChannels: 1,
        getChannelData: () => new Float32Array(3000),
      });
    },
  );
  const track = (address: string) => ({ address, output: {} as AudioNode });
  const tracks = [track("/a"), track("/b")];
  recording = new Recording({} as AudioContext, ABOUT, tracks);
});
afterEach(() => {
  recording.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = () => vi.advanceTimersByTimeAsync(0);
const added = () => told.flatMap((message) => ("add" in message ? [message.add] : []));
const forgotten = () => told.flatMap((message) => ("forget" in message ? [message.forget] : []));
const numbers = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("a recording in pieces", () => {
  it("loads the next half minute, always the piece first that's needed first", async () => {
    recording.open();
    await settle();
    expect(added()).toEqual(numbers(0, 10));
    expect(asked.slice(0, 4)).toEqual(["/a/0", "/b/0", "/a/1", "/b/1"]);
    expect(recording.readyUntil(0)).toBe(33);
    expect(recording.readyUntil(34)).toBe(34);
  });

  it("goes on while the song plays, and keeps ten seconds for a jump back", async () => {
    recording.open();
    await settle();
    recording.follow(20);
    await settle();
    expect(added()).toEqual(numbers(0, 16));
    expect(forgotten()).toEqual([0, 1, 2]);
    expect(recording.readyUntil(10)).toBe(51);
    expect(asked).toHaveLength(2 * 17);
  });

  it("has the beginning of a passage ready before that begins again", async () => {
    recording.open();
    await settle();
    recording.follow(65, { start: 10, end: 70 });
    await settle();
    // First the end of the passage, then its beginning, and then what follows if it doesn't repeat
    expect(added().slice(11)).toEqual([21, 22, 23, 11, 12, 13, ...numbers(24, 31)]);
    expect(forgotten()).toEqual([0, 1, 2]);
    // Someone has just marked its end, and the song hasn't gone back yet.
    recording.follow(71, { start: 10, end: 70 });
    await settle();
    expect(added().at(-1)).toBe(33);
    expect(recording.readyUntil(10)).toBe(42);
    recording.follow(71);
    expect(forgotten()).toEqual([0, 1, 2, ...numbers(3, 13)]);
  });

  it("keeps the beginning of a passage as long as that has no end", async () => {
    recording.open();
    await settle();
    recording.follow(50, { start: 10, end: Number.POSITIVE_INFINITY });
    await settle();
    // What comes next is still more important.
    expect(added().slice(11)).toEqual([...numbers(16, 26), 11, 12, 13]);
    expect(forgotten()).toEqual([0, 1, 2]);
    expect(recording.readyUntil(10)).toBe(42);
  });

  // From the usual ones up to the best recordings that people can buy
  it.each([44_100, 48_000, 88_200, 96_000, 176_400, 192_000])(
    "never needs more than 50 MB on a phone with %i samples per second, but always has enough to go on",
    async (rate) => {
      const about = { rate, samples: 1800 * rate, perPiece: 32 * 4096 };
      const track = (address: string) => ({ address, output: {} as AudioNode });
      const tracks = [track("/a"), track("/b")];
      const supply = sparingSupply(about);
      recording = new Recording({} as AudioContext, about, tracks, [], supply);
      recording.open();
      await settle();
      let most = 0;
      // A passage begins far away from here, which takes the most.
      const passage = { start: 100.7, end: 900 };
      for (let place = 500; place < 540; place += 0.25) {
        recording.follow(place, passage);
        await settle();
        most = Math.max(most, added().length - forgotten().length);
        // At twice the speed, it needs four seconds to begin.
        expect(recording.readyUntil(place)).toBeGreaterThan(place + 4);
        expect(recording.readyUntil(passage.start)).toBeGreaterThan(passage.start + 4);
      }
      // Two tracks with two sides each, and four bytes for every sample
      expect((most * about.perPiece * 2 * 2 * 4) / 1e6).toBeLessThan(50);
    },
  );

  it("loads nothing after the end, where there's nothing to wait for", async () => {
    recording.open();
    recording.follow(80);
    await settle();
    expect(added().at(-1)).toBe(33);
    expect(recording.readyUntil(80)).toBe(Number.POSITIVE_INFINITY);
    recording.follow(100);
    await settle();
    expect(asked).not.toContain("/a/34");
  });

  it("turns to another place at once after a jump, without everything in between", async () => {
    let arrive = () => {};
    const slow = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    answer = () => slow.then(() => new Response("sound"));
    recording.open();
    await settle();
    recording.follow(50);
    recording.follow(60);
    arrive();
    await settle();
    expect(asked.slice(0, 4)).toEqual(["/a/0", "/b/0", "/a/20", "/b/20"]);
  });

  it.each([
    [() => Promise.reject(new TypeError("Failed to fetch")), "connection"],
    [() => new Response("", { status: 502 }), "connection"],
    [() => new Response("", { status: 503 }), "folder"],
    [() => new Response("", { status: 404 }), "file"],
    [() => new Response("", { status: 500 }), "file"],
  ])("says what's wrong, and tries again until it works", async (failure, trouble) => {
    const listener = vi.fn();
    recording.subscribe(listener);
    answer = failure;
    recording.open();
    await settle();
    expect(recording.trouble()).toBe(trouble);
    expect(listener).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked.length).toBe(2 * 6);
    expect(added()).toEqual([]);

    answer = () => new Response("sound");
    await vi.advanceTimersByTimeAsync(1000);
    expect(recording.trouble()).toBeUndefined();
    expect(added()).toEqual(numbers(0, 10));
  });

  it("doesn't blame the connection for a piece that can't be opened", async () => {
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        decodeAudioData = () => Promise.reject(new Error("Unable to decode audio data"));
      },
    );
    const track = { address: "/a", output: {} as AudioNode };
    const damaged = new Recording({} as AudioContext, ABOUT, [track]);
    damaged.open();
    await settle();
    expect(damaged.trouble()).toBe("file");
    damaged.close();
  });

  it("only counts a piece once all of its tracks are there", async () => {
    answer = (address) => new Response("", { status: address.startsWith("/b") ? 502 : 200 });
    recording.open();
    await settle();
    expect([added(), recording.readyUntil(0)]).toEqual([[], 0]);
  });

  it("does nothing any more after it was closed, and can be opened again", async () => {
    answer = () => new Response("", { status: 502 });
    recording.open();
    await settle();
    recording.close();
    expect(told.at(-1)).toEqual({ close: true });
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toHaveLength(2);
    answer = () => new Response("sound");
    recording.open();
    await settle();
    expect(added()).toEqual(numbers(0, 10));
  });

  it("starts over if it's closed and opened again in the middle of loading", async () => {
    answer = () => new Promise(() => {});
    recording.open();
    await settle();
    recording.close();
    answer = () => new Response("sound");
    recording.open();
    await settle();
    expect(added()).toEqual(numbers(0, 10));
  });
});
