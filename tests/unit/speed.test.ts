import createCore from "virtual:stretch-core";
import { beforeAll, describe, expect, it } from "vitest";
import { Attacks } from "~/audio/attacks";
import { Stretcher } from "~/audio/stretcher";
import { Tape } from "~/audio/tape";
import { metronome } from "../e2e/flac";

const [BLOCK, CLOCK, RATE, SECONDS] = [128, 48_000, 44_100, 8];
let stretchers: Stretcher[];
beforeAll(async () => {
  stretchers = [new Stretcher(await createCore()), new Stretcher(await createCore())];
});

/** A tape with this recording. The notes in it begin at these moments. */
function tapeWith(recording: Float32Array, starts: number[] = []) {
  const perPiece = 50_000;
  const about = { rate: RATE, samples: recording.length, perPiece };
  const tape = new Tape(about, CLOCK, new Attacks(starts, SECONDS));
  for (let i = 0; i * perPiece < recording.length; i++) {
    tape.add(i, [recording.subarray(i * perPiece, (i + 1) * perPiece)]);
  }
  for (const stretcher of stretchers) {
    stretcher.configure(1, RATE);
  }
  tape.use(stretchers);
  return tape;
}

type Plan = { at: number; place: number; speed: number; known?: number }[];
/** What the tape plays. Everything is known as early as the page says it, in seconds. */
function listen(tape: Tape, seconds: number, plan: Plan) {
  const heard = new Float32Array(Math.ceil((seconds * CLOCK) / BLOCK) * BLOCK);
  const todo = plan.map(({ known = 0.15, ...what }) => ({ ...what, from: what.at - known }));
  for (let time = 0; time < heard.length; time += BLOCK) {
    while (todo[0] && todo[0].from * CLOCK <= time) {
      const { at = 0, place = 0, speed = 1 } = todo.shift() ?? {};
      tape.play(Math.round(at * CLOCK), place, speed);
    }
    const block = [new Float32Array(BLOCK)];
    tape.fill(block, time);
    heard.set(block[0] ?? [], time);
  }
  return heard;
}

const part = (heard: Float32Array, from: number, to: number) =>
  heard.subarray(Math.round(from * CLOCK), Math.round(to * CLOCK));
const largest = (sound: Float32Array) => sound.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
/** The loudness of every hundredth of a second, in decibels. */
function levels(sound: Float32Array) {
  const size = CLOCK / 100;
  return Array.from({ length: Math.floor(sound.length / size) }, (_, i) => {
    const power = sound.subarray(i * size, (i + 1) * size).reduce((sum, v) => sum + v * v, 0);
    return 10 * Math.log10(power / size + 1e-12);
  });
}
/** When a click has reached a quarter of its strength, in seconds. */
function clickIn(heard: Float32Array, around: number) {
  const near = part(heard, around - 0.05, around + 0.05);
  const limit = largest(near) / 4;
  return around - 0.05 + near.findIndex((value) => Math.abs(value) > limit) / CLOCK;
}
const tone = (pitch: number) =>
  Float32Array.from(
    { length: RATE * SECONDS },
    (_, i) => 0.3 * Math.sin((2 * Math.PI * pitch * i) / RATE),
  );
const starts = [0.4, 1, 1.5, 2.2, 3, 3.4, 4.1, 5, 6, 6.8];
const SPEEDS = [0.25, 0.5, 0.75, 0.95, 1.25, 1.5, 2];

describe("a recording at another speed", () => {
  it.each(SPEEDS)("has the same pitch and stays as loud as it was, at %f", (speed) => {
    const heard = listen(tapeWith(tone(440), starts), 2.5, [{ at: 0.2, place: 0.5, speed }]);
    const steady = part(heard, 0.4, 2.4);
    for (const level of levels(steady)) {
      expect(Math.abs(level - -13.5)).toBeLessThan(1.5);
    }
    const crossings = steady.reduce(
      (n, v, i) => n + (i && v >= 0 && (steady[i - 1] ?? 0) < 0 ? 1 : 0),
      0,
    );
    expect(crossings / 2).toBeCloseTo(440, -0.5);
  });

  it.each(SPEEDS)("lets every note begin in time, at %f", (speed) => {
    const clicks = metronome(starts, SECONDS, RATE);
    const heard = listen(tapeWith(clicks, starts), 4, [{ at: 0.2, place: 0, speed }]);
    const due = starts.map((start) => 0.2 + start / speed).filter((at) => at < 3.9);
    expect(due.length).toBeGreaterThanOrEqual(1);
    for (const at of due) {
      expect(Math.abs(clickIn(heard, at) - at), `the click at ${at} s`).toBeLessThan(0.008);
    }
  });

  it.each([0.25, 0.5])("keeps every note in one piece, wherever it begins, at %f", (speed) => {
    const [first, second] = [1, 1.2];
    const clicks = metronome([first, second], SECONDS, RATE);
    // The library works in steps of 30 ms, and gets its orders every 2.9 ms. So it takes 90 ms
    // until a note falls on the same point again.
    for (let i = 0; i < 45; i++) {
      const place = first - 0.05 + i * 0.002 * speed;
      const at = 0.2 + (second - place) / speed;
      const heard = listen(tapeWith(clicks, [first, second]), at + 0.1, [
        { at: 0.2, place, speed },
      ]);
      const power = (from: number, to: number) =>
        part(heard, at + from, at + to).reduce((sum, value) => sum + value * value, 0);
      // A click is over after 12 ms.
      expect(power(-0.003, 0.015) / power(-0.05, 0.05), `from ${place} s`).toBeGreaterThan(0.9);
    }
  });

  it("hardly lets anyone hear a note before it begins", () => {
    const clicks = metronome(starts, SECONDS, RATE);
    const heard = listen(tapeWith(clicks, starts), 5, [{ at: 0.2, place: 0, speed: 0.25 }]);
    const at = 0.2 + 1 / 0.25;
    const click = largest(part(heard, at - 0.01, at + 0.03));
    expect(largest(part(heard, at - 0.3, at - 0.03)) / click).toBeLessThan(0.02);
  });

  it("changes on the way without a gap or a click, also from and to the original", () => {
    const heard = listen(tapeWith(tone(440)), 3, [
      { at: 0.2, place: 1, speed: 1 },
      { at: 0.8, place: 1.6, speed: 0.5 },
      { at: 1.4, place: 1.9, speed: 0.7 },
      { at: 2, place: 2.32, speed: 1 },
      { at: 2.5, place: 2.82, speed: 1.5 },
    ]);
    const steady = part(heard, 0.25, 2.9);
    expect(Math.min(...levels(steady))).toBeGreaterThan(-16);
    const steps = steady.map((value, i) => (i ? value - (steady[i - 1] ?? 0) : 0));
    // The tone itself has steps of 0.017.
    expect(largest(steps)).toBeLessThan(0.025);
  });

  it("is heard a little later if there's no time to get going, but at the right place", () => {
    const clicks = metronome(starts, SECONDS, RATE);
    const heard = listen(tapeWith(clicks, starts), 2, [
      { at: 0.2, place: 0.8, speed: 0.5, known: 0 },
    ]);
    expect(clickIn(heard, 0.6) - 0.6).toBeCloseTo(0, 2);
  });
});

describe("a passage that repeats", () => {
  it.each([0.5, 1, 1.5])("goes on without a gap and in rhythm, at %f", (speed) => {
    const clicks = metronome(starts, SECONDS, RATE);
    const both = tone(300).map((value, i) => value / 10 + (clicks[i] ?? 0));
    const long = 1.2 / speed;
    const plan = [0, 1, 2, 3].map((i) => ({ at: 0.2 + i * long, place: 0.97, speed, known: 0.9 }));
    const heard = listen(tapeWith(both, starts), 0.2 + 3.5 * long, plan);
    for (const [i, place] of [0, 1, 2].flatMap((i) => [1, 1.5].map((p) => [i, p] as const))) {
      const at = 0.2 + i * long + (place - 0.97) / speed;
      expect(Math.abs(clickIn(heard, at) - at), `${place} s, ${i} times later`).toBeLessThan(0.008);
    }
    expect(Math.min(...levels(part(heard, 0.3, 0.2 + 3.4 * long)))).toBeGreaterThan(-38);
  });

  it("ends as soon as something else is planned for an earlier moment", () => {
    const ramp = Float32Array.from({ length: RATE * SECONDS }, (_, i) => i / RATE / 10);
    const heard = listen(tapeWith(ramp), 2, [
      { at: 0.2, place: 1, speed: 1 },
      { at: 1, place: 1, speed: 1, known: 0.8 },
      { at: 0.7, place: 1.5, speed: 1 },
    ]);
    // It simply goes on, sample by sample.
    expect(heard[CLOCK * 1.5]).toBeCloseTo(0.23, 5);
    const steps = part(heard, 0.3, 1.9).map((v, i, all) => (i ? v - (all[i - 1] ?? 0) : 0));
    expect(largest(steps)).toBeLessThan(0.00001);
  });
});
