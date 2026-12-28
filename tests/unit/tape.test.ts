import { describe, expect, it } from "vitest";
import { Attacks } from "~/audio/attacks";
import { Tape } from "~/audio/tape";

const BLOCK = 128;

/** What the tape plays during these samples of the clock, in blocks like in a browser. */
function listen(tape: Tape, from: number, to: number, sides = 1) {
  const all = Array.from({ length: sides }, () => new Float32Array(to - from));
  for (let time = from; time < to; time += BLOCK) {
    const block = all.map(() => new Float32Array(BLOCK));
    tape.fill(block, time);
    all.forEach((side, s) => {
      side.set(block[s]?.subarray(0, to - time) ?? [], time - from);
    });
  }
  return all;
}

function record(sound: (time: number) => number, { rate = 48_000, seconds = 1, perPiece = 5000 }) {
  const samples = rate * seconds;
  const whole = Float32Array.from({ length: samples }, (_, i) => sound(i / rate));
  const pieces = Array.from({ length: Math.ceil(samples / perPiece) }, (_, i) =>
    whole.subarray(i * perPiece, (i + 1) * perPiece),
  );
  return { about: { rate, samples, perPiece }, whole, pieces };
}
const tone = (pitch: number) => (time: number) => 0.8 * Math.sin(2 * Math.PI * pitch * time);

function load(recorded: ReturnType<typeof record>, clockRate: number, without: number[] = []) {
  const tape = new Tape(
    recorded.about,
    clockRate,
    new Attacks([], recorded.whole.length / recorded.about.rate),
  );
  for (const [i, piece] of recorded.pieces.entries()) {
    if (!without.includes(i)) {
      tape.add(i, [piece, piece.map((value) => value / 2)]);
    }
  }
  return tape;
}
const largest = (values: Iterable<number>) =>
  [...values].reduce((max, value) => Math.max(max, Math.abs(value)), 0);

describe("the tape", () => {
  it("plays exactly the numbers of the recording, across all pieces and on both sides", () => {
    const recorded = record((time) => Math.sin(time * 1e5) * 0.9, {});
    const tape = load(recorded, 48_000);
    tape.play(1000, 0);
    const [left, right] = listen(tape, 1000, 1000 + 48_000, 2);
    expect(left).toEqual(recorded.whole);
    expect(right).toEqual(recorded.whole.map((value) => value / 2));
  });

  it.each([
    [44_100, 48_000],
    [48_000, 44_100],
    [22_050, 48_000],
    [96_000, 48_000],
    [88_200, 44_100],
  ])("plays a recording with %i samples per second on a clock with %i", (rate, clockRate) => {
    for (const pitch of [55, 1000, 9000]) {
      const tape = load(record(tone(pitch), { rate }), clockRate);
      tape.play(0, 0.25);
      const [heard = new Float32Array()] = listen(tape, 0, clockRate / 2);
      const ideal = heard.map((_, i) => tone(pitch)(0.25 + i / clockRate));
      // Less than what 13 bits can tell apart, also where two pieces meet
      const wrong = largest(heard.map((value, i) => value - (ideal[i] ?? 0)));
      expect(wrong, `${pitch} Hz`).toBeLessThan(1.5e-4);
    }
  });

  it("leaves out tones that are too high for the clock, instead of turning them into others", () => {
    const tape = load(record(tone(30_000), { rate: 96_000 }), 48_000);
    tape.play(0, 0.25);
    expect(largest(listen(tape, 0, 24_000)[0] ?? [])).toBeLessThan(1e-3);
  });

  it("is always at the place that belongs to the time, however late it's asked", () => {
    const tape = load(
      record((time) => time, { rate: 44_100 }),
      48_000,
    );
    tape.play(0, 0.1);
    const [late = new Float32Array()] = listen(tape, 24_000, 24_128);
    expect(late[0]).toBeCloseTo(0.6, 4);
    expect(late[127]).toBeCloseTo(0.6 + 127 / 48_000, 4);
  });

  it("isn't confused if the browser tells the time of the block before", () => {
    const recorded = record((time) => Math.sin(time * 1e5) * 0.9, {});
    const tape = load(recorded, 48_000);
    tape.play(0, 0);
    const heard = Array.from({ length: 40 }, (_, block) => {
      const sides = [new Float32Array(BLOCK)];
      const isBusy = block === 7 || block === 20 || block === 21;
      tape.fill(sides, isBusy ? (block - 1) * BLOCK : block * BLOCK);
      return [...(sides[0] ?? [])];
    });
    expect(heard.flat()).toEqual([...recorded.whole.subarray(0, 40 * BLOCK)]);
  });

  it("begins and ends without a click, and has its full volume when it's due", () => {
    const tape = load(
      record(() => 0.5, {}),
      48_000,
    );
    tape.play(1000, 0.2);
    const before = listen(tape, 0, 24 * BLOCK);
    tape.stop();
    const after = listen(tape, 24 * BLOCK, 32 * BLOCK);
    const heard = Float32Array.from([before, after].flatMap(([side = []]) => [...side]));
    expect(largest(heard.subarray(0, 700))).toBe(0);
    expect(heard[1000]).toBe(0.5);
    expect(heard[24 * BLOCK - 1]).toBe(0.5);
    expect(largest(heard.subarray(24 * BLOCK + 300))).toBe(0);
    const steps = heard.map((value, i) => (i ? value - (heard[i - 1] ?? 0) : 0));
    expect(largest(steps)).toBeLessThan(0.005);
  });

  it("is busy until the last sound has faded out", () => {
    const tape = load(
      record(() => 0.5, {}),
      48_000,
    );
    expect(tape.isBusy).toBe(false);
    tape.play(1000, 0.2);
    listen(tape, 0, 1280);
    tape.stop();
    const [end = new Float32Array()] = listen(tape, 1280, 1280 + 2 * BLOCK);
    expect(end[0]).toBeGreaterThan(0.4);
    expect(end.at(-1)).toBe(0);
    listen(tape, 1536, 1536 + BLOCK);
    expect(tape.isBusy).toBe(false);
  });

  it("is over at once if it has to be, and can begin again after that", () => {
    const tape = load(
      record(() => 0.5, {}),
      48_000,
    );
    tape.play(0, 0.2);
    listen(tape, 0, 1280);
    tape.stop(true);
    expect(tape.isBusy).toBe(false);
    expect(largest(listen(tape, 1280, 2560)[0] ?? [])).toBe(0);
    tape.play(4000, 0.2);
    expect(listen(tape, 2560, 5120)[0]?.at(-1)).toBe(0.5);
  });

  it("goes on elsewhere after a jump, and plays nothing twice", () => {
    const tape = load(
      record((time) => (time < 0.5 ? 0.25 : 0.75), {}),
      48_000,
    );
    tape.play(0, 0.1);
    listen(tape, 0, 1280);
    tape.stop();
    tape.play(3000, 0.7);
    const [heard = new Float32Array()] = listen(tape, 1280, 1280 + 4096);
    expect(largest(heard.subarray(300, 1400))).toBe(0);
    expect(heard[3000 - 1280]).toBe(0.75);
    expect(heard.at(-1)).toBe(0.75);
  });

  it("is silent before the beginning, after the end, and where a piece is missing", () => {
    const recorded = record(() => 0.5, {});
    const tape = load(recorded, 48_000, [2]);
    tape.play(0, -0.01);
    const [heard = new Float32Array()] = listen(tape, 0, 50_000);
    expect(largest(heard.subarray(0, 480))).toBe(0);
    expect(heard[480]).toBe(0.5);
    expect(largest(heard.subarray(480 + 10_000, 480 + 15_000))).toBe(0);
    expect(heard[480 + 15_000]).toBe(0.5);
    expect(largest(heard.subarray(480 + 48_000))).toBe(0);
    tape.forget(3);
    expect(largest(listen(tape, 480 + 15_000, 480 + 20_000)[0] ?? [])).toBe(0);
  });
});
