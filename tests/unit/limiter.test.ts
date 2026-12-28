import { describe, expect, it } from "vitest";
import { Limiter } from "~/audio/limiter";

const RATE = 48_000;
/** All sound comes out this many samples later. */
const DELAY = 240;

function limit(...sides: Float32Array[]) {
  const limiter = new Limiter(RATE, 2);
  const result = sides.map((side) => new Float32Array(side.length));
  for (let i = 0; i < (sides[0]?.length ?? 0); i += 128) {
    const part = (side: Float32Array) => side.subarray(i, i + 128);
    limiter.process(sides.map(part), result.map(part));
  }
  return result as [Float32Array, Float32Array];
}
const tone = (volume: (time: number) => number, seconds = 1) =>
  Float32Array.from(
    { length: RATE * seconds },
    (_, i) => volume(i / RATE) * Math.sin((2 * Math.PI * 440 * i) / RATE),
  );
const largest = (values: Float32Array) =>
  values.reduce((max, value) => Math.max(max, Math.abs(value)), 0);

describe("the limiter", () => {
  it("doesn't change a single number of a recording that's as loud as possible", () => {
    const loud = tone(() => 1)
      .fill(1, 5000, 5100)
      .fill(-1, 5100, 5200);
    const other = tone((time) => time);
    const [left, right] = limit(loud, other);
    expect(left.subarray(DELAY)).toEqual(loud.subarray(0, -DELAY));
    expect(right.subarray(DELAY)).toEqual(other.subarray(0, -DELAY));
  });

  it.each([1.01, 1.8, 2.6, 10])("keeps sound that reaches %f below the limit", (volume) => {
    const [left] = limit(
      tone(() => volume),
      tone(() => 0.1),
    );
    expect(largest(left)).toBeLessThan(1);
    expect(largest(left.subarray(RATE / 2))).toBeGreaterThan(0.95);
  });

  it("catches a single loud moment, also on only one side, and treats both sides alike", () => {
    const [quiet, peak] = [tone(() => 0.5), tone(() => 0.5)];
    peak[20_000] = 3;
    const [left, right] = limit(quiet, peak);
    expect(largest(right)).toBeCloseTo(0.99);
    // At the loudest moment, the other side gets softer by the same amount.
    const expected = ((quiet[20_000] ?? 0) * 0.99) / 3;
    expect(left[20_000 + DELAY]).toBeCloseTo(expected, 5);
  });

  it("turns the volume without a click, and all the way back afterwards", () => {
    const steady = new Float32Array(RATE * 4).fill(0.4);
    const burst = new Float32Array(RATE * 4).fill(2, 10_000, 12_000);
    const [volume] = limit(steady, burst);
    const steps = volume.map((value, i) => (i > DELAY ? value - (volume[i - 1] ?? 0) : 0));
    expect(largest(steps)).toBeLessThan(0.002);
    expect(volume[11_000]).toBeCloseTo(0.4 * 0.495, 3);
    expect(volume[14_000]).toBeLessThan(0.39);
    expect(volume.subarray(RATE * 3)).toEqual(steady.subarray(RATE * 3));
  });

  it("can forget the sound that hasn't come out yet", () => {
    const limiter = new Limiter(RATE, 2);
    const out = [new Float32Array(1024), new Float32Array(1024)];
    limiter.process([new Float32Array(1024).fill(0.5), new Float32Array(1024).fill(0.5)], out);
    expect(out[0]?.at(-1)).toBe(0.5);
    limiter.forget();
    limiter.process([], out);
    expect(out.map((side) => largest(side))).toEqual([0, 0]);
  });

  it("lets the last sounds out when nothing comes in any more", () => {
    const limiter = new Limiter(RATE, 2);
    const last = [new Float32Array(128).fill(0.5), new Float32Array(128).fill(0.5)];
    const out = () => [new Float32Array(128), new Float32Array(128)];
    limiter.process(last, out());
    const [second, third] = [out(), out()];
    limiter.process([], second);
    limiter.process([], third);
    expect(second[0]?.[DELAY - 128]).toBe(0.5);
    expect(third[0]?.[DELAY]).toBeUndefined();
    expect(third[0]?.[127]).toBe(0);
  });
});
