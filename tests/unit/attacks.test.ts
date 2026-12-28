import { describe, expect, it } from "vitest";
import { Attacks } from "~/audio/attacks";

/** How fast the recording runs, compared with its own speed, while the song plays at `speed`. */
function pace(attacks: Attacks, place: number, speed: number) {
  const step = 0.0001;
  const passed =
    attacks.inRecording(place + step * speed, speed) - attacks.inRecording(place, speed);
  return passed / step;
}

describe("the beginnings of notes in a slower recording", () => {
  const attacks = new Attacks([3, 1, 1.01, 3.04], 5);

  it.each([0.25, 0.5, 0.75])(
    "come exactly in time, and keep their natural speed at %f",
    (speed) => {
      for (const start of [1, 3]) {
        expect(attacks.inRecording(start, speed)).toBeCloseTo(start, 9);
        for (const seconds of [-0.007, 0, 0.007]) {
          expect(pace(attacks, start + seconds * speed, speed)).toBeCloseTo(1, 6);
        }
      }
      // What's between them makes up for it.
      expect(pace(attacks, 2, speed)).toBeLessThan(speed);
      expect(pace(attacks, 2, speed)).toBeGreaterThan(speed * 0.8);
    },
  );

  it("never let the recording stand still, jump or go back, also if notes follow quickly", () => {
    const starts = Array.from({ length: 60 }, (_, i) => 0.01 + (i * i * 0.05) / 40);
    const quick = new Attacks(starts, 5);
    for (const speed of [0.25, 0.4, 0.9]) {
      for (let place = 0; place < 5; place += 0.0007) {
        const now = pace(quick, place, speed);
        expect(now).toBeGreaterThan(speed / 3);
        expect(now).toBeLessThan(1.0001);
      }
      expect(quick.inRecording(5, speed)).toBe(5);
    }
  });

  it.each([0.25, 0.5, 0.75])("are reached in time from everywhere, at %f", (speed) => {
    for (const place of [0, 0.8, 0.98, 0.999, 1, 1.001, 1.04, 1.9, 2.1, 2.95, 2.99]) {
      const start = place < 2 ? 1 : 3;
      const recorded = start - attacks.inRecording(place, speed);
      expect(attacks.paceAt(place, speed) * ((start - place) / speed)).toBeCloseTo(recorded, 9);
    }
    expect(attacks.paceAt(3, speed)).toBe(1);
    expect(new Attacks([], 5).paceAt(2, speed)).toBe(speed);
  });

  it("don't matter at the recording's own speed, above it, and outside of the song", () => {
    for (const place of [-1, 0, 0.99, 1.01, 4, 5, 6]) {
      expect([1, 1.5, 2].map((speed) => attacks.inRecording(place, speed))).toEqual([
        place,
        place,
        place,
      ]);
      expect([1, 1.5, 2].map((speed) => attacks.paceAt(place, speed))).toEqual([1, 1.5, 2]);
    }
    expect([-1, 0, 5, 6].map((place) => attacks.inRecording(place, 0.5))).toEqual([-1, 0, 5, 6]);
    expect(new Attacks([], 5).inRecording(2, 0.5)).toBeCloseTo(2);
  });
});
