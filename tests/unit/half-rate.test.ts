import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addTreble } from "~/piano/half-rate";
import { Piano } from "~/piano/piano";
import { RECORDINGS } from "~/piano/recordings";

const FULL = 48_000;

/**
 * How loud a tone is, in decibels, after a browser has played it with half of its samples. A key
 * without a recording of its own uses that of a neighbour, a little faster or slower.
 */
function heard(pitch: number, speed: number, prepare = addTreble) {
  const turn = (2 * Math.PI * pitch) / FULL;
  const half = Float32Array.from({ length: 13_000 }, (_, i) => Math.sin(turn * 2 * i));
  prepare(half);
  // Browsers draw a straight line between two samples.
  const played = Array.from({ length: 24_000 }, (_, i) => {
    const at = 100 + (i * speed) / 2;
    const [left = 0, right = 0] = half.subarray(Math.floor(at), Math.floor(at) + 2);
    return left + (right - left) * (at % 1);
  });
  let [re, im] = [0, 0];
  for (const [i, value] of played.entries()) {
    // It fades in and out, so that nothing but this tone counts.
    const share = value * (1 - Math.cos((2 * Math.PI * i) / played.length));
    re += share * Math.cos(turn * speed * i);
    im += share * Math.sin(turn * speed * i);
  }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / played.length);
}
const KEY = 2 ** (1 / 12);

describe("the piano's recordings at half the rate", () => {
  it.each([100, 1000, 2500, 4000, 6000, 8000])("sound as loud as before at %i Hz", (pitch) => {
    for (const speed of [1, KEY, 1 / KEY]) {
      expect(Math.abs(heard(pitch, speed))).toBeLessThan(0.7);
    }
  });

  it("would lose some treble without the correction", () => {
    expect(heard(8000, KEY, () => {})).toBeLessThan(-3);
  });
});

/** How many samples a recording has. An Ogg file says that in the header of its last page. */
function samplesOf(name: string) {
  const file = readFileSync(`public/piano/v1/${name}.ogg`);
  return Number(file.readBigInt64LE(file.lastIndexOf("OggS") + 6));
}

describe("the memory of a phone", () => {
  it("has room for the whole piano, and for more", () => {
    // Two sides, with four bytes for every sample
    const megabytes = (part: (needsFullRate: boolean) => number) =>
      RECORDINGS.reduce(
        (sum, { name, needsFullRate }) => sum + samplesOf(name) * 8 * part(needsFullRate),
        0,
      ) / 1e6;
    expect(megabytes(() => 1)).toBeCloseTo(310, -1);
    expect(megabytes((needsFullRate) => (needsFullRate ? 1 : 0.5))).toBeLessThan(182);
  });
});

describe("loading the piano", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Loads it with files that take a moment, and says how. */
  async function load(savesMemory: boolean) {
    let [now, most] = [0, 0];
    const opened = { full: 0, half: 0 };
    vi.stubGlobal("fetch", async () => {
      most = Math.max(most, ++now);
      await new Promise((over) => setTimeout(over));
      now--;
      return new Response("sound");
    });
    const opener = (rate: keyof typeof opened) => async () => {
      opened[rate]++;
      return { numberOfChannels: 0 };
    };
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        decodeAudioData = opener("half");
      },
    );
    const context = { decodeAudioData: opener("full") } as unknown as BaseAudioContext;
    const shares: number[] = [];
    const onProgress = (share: number) => shares.push(share);
    await Piano.load({ context, output: {} as AudioNode, savesMemory, onProgress });
    return { most, opened, shares };
  }

  it("leaves room for the song on a phone, but opens every recording", async () => {
    const { most, opened, shares } = await load(true);
    expect(most).toBe(6);
    expect(opened.full + opened.half).toBe(RECORDINGS.length);
    expect(opened.half).toBe(RECORDINGS.filter(({ needsFullRate }) => !needsFullRate).length);
    expect([shares.length, shares.at(-1)]).toEqual([RECORDINGS.length, 1]);
  });

  it("asks for everything at once on a laptop, and keeps every sample", async () => {
    const { most, opened } = await load(false);
    expect(most).toBe(RECORDINGS.length);
    expect(opened).toEqual({ full: RECORDINGS.length, half: 0 });
  });
});
