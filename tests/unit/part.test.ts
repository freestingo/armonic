import { describe, expect, it } from "vitest";
import { KEYS } from "~/piano/keys";
import { type Fingers, type Part, partWith, pulled, WHOLE } from "~/piano/part";

const key = (name: string) => {
  const found = KEYS.find((one) => one.name === name);
  if (!found) {
    throw new Error(`There's no key called ${name}`);
  }
  return found;
};
const midi = (...names: string[]) => names.map((name) => key(name).midi);
/** The white keys that are completely visible, from the first to the last. */
const visible = ({ left, width }: Part) => {
  const whites = KEYS.filter(
    (one) => !one.black && one.left > left - 1e-6 && one.left + one.width < left + width + 1e-6,
  );
  return [whites[0]?.name, whites.at(-1)?.name, whites.length];
};

describe("the part that a song uses", () => {
  it("begins with its lowest key and ends with its highest", () => {
    expect(visible(partWith(midi("G4", "D2", "C6", "A3")))).toEqual(["D2", "C6", 28]);
    expect(partWith(midi("A0", "C8"))).toEqual(WHOLE);
  });

  it("doesn't cut a black key at the edge", () => {
    expect(visible(partWith(midi("F♯2", "C4", "A♯5")))).toEqual(["F2", "B5", 25]);
  });

  it("is never narrower than two octaves, also at the ends of the keyboard", () => {
    expect(visible(partWith(midi("C4", "E4", "G4")))).toEqual(["F3", "E5", 14]);
    expect(visible(partWith(midi("A0")))).toEqual(["A0", "G2", 14]);
    expect(visible(partWith(midi("C8")))).toEqual(["D6", "C8", 14]);
  });

  it("is the whole keyboard for a song without notes", () => {
    expect(partWith([])).toEqual(WHOLE);
  });
});

describe("two fingers", () => {
  const song = partWith(midi("C2", "C7"));
  /** Which place on the keyboard is under a place on the screen. */
  const under = (part: Part, place: number) => part.left + place * part.width;

  it("keep the keys that are under them", () => {
    const moves: [Fingers, Fingers][] = [
      [
        [0.4, 0.6],
        [0.3, 0.7],
      ],
      [
        [0.7, 0.3],
        [0.65, 0.35],
      ],
      [
        [0.4, 0.6],
        [0.5, 0.7],
      ],
    ];
    for (const [from, to] of moves) {
      const after = pulled(song, from, to);
      for (const finger of [0, 1] as const) {
        expect(under(after, to[finger])).toBeCloseTo(under(song, from[finger]), 6);
      }
    }
  });

  it("can't go past the ends of the keyboard", () => {
    expect(pulled(song, [0.2, 0.8], [0.45, 0.55])).toEqual(WHOLE);
    const right = pulled(song, [0.9, 0.95], [0.05, 0.1]);
    expect(right.width).toBeCloseTo(song.width, 6);
    expect(right.left + right.width).toBeCloseTo(1, 6);
  });

  it("can't get closer than one octave", () => {
    const close = pulled(pulled(song, [0.45, 0.55], [0, 1]), [0.45, 0.55], [0, 1]);
    expect(close.width * 52).toBeCloseTo(8, 6);
    // One finger above the other is no reason to jump.
    const same = pulled(song, [0.5, 0.5], [0.5, 0.5]);
    expect(same.left).toBeCloseTo(song.left, 6);
    expect(same.width).toBeCloseTo(song.width, 6);
  });
});
