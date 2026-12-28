import { describe, expect, it } from "vitest";
import { Heard } from "../e2e/sound";

const RATE = 1000;
function heard(startedAt: number, left: number[], right = left, pauses: Heard["pauses"] = []) {
  const [a, b] = [left, right].map((side) =>
    Buffer.from(Float32Array.from(side).buffer).toString("base64"),
  );
  const about = { rate: RATE, startedAt, presses: [], delays: [], latency: 0, pauses };
  return new Heard({ ...about, left: a ?? "", right: b ?? "" });
}

describe("what several pages have played", () => {
  it("is put together at the right time, with silence in between", () => {
    const first = heard(5000, [0.25, 0.5], [0.5, 0.75]);
    const all = first.followedBy(heard(5005, [1, 1])).followedBy(heard(5008, [0.125]));
    expect(all.startedAt).toBe(5000);
    expect([...all.left]).toEqual([0.25, 0.5, 0, 0, 0, 1, 1, 0, 0.125]);
    expect([...all.right]).toEqual([0.5, 0.75, 0, 0, 0, 1, 1, 0, 0.125]);
  });

  it("also works if a page has played nothing", () => {
    const [silent, loud] = [heard(5000, []), heard(5002, [1])];
    expect([...silent.followedBy(loud).left]).toEqual([0, 0, 1]);
    expect([...loud.followedBy(heard(5009, [])).left].slice(0, 2)).toEqual([1, 0]);
  });
});

describe("the pauses of a busy computer", () => {
  const pauses = [
    { at: 2, length: 3 },
    { at: 7, length: 1 },
  ];
  // The zero between 3 and 4 is from the page itself.
  const all = heard(5000, [1, 2, 0, 0, 0, 3, 0, 0, 4], [5, 6, 0, 0, 0, 7, 0, 0, 8], pauses);

  it("can be taken out, but not the gaps that the page has made", () => {
    expect([...all.unbroken(5000).left]).toEqual([1, 2, 3, 0, 4]);
    expect([...all.unbroken(5000).right]).toEqual([5, 6, 7, 0, 8]);
  });

  it("stay where they are before the time from which on it matters", () => {
    const later = all.unbroken(5006);
    expect([...later.left]).toEqual([1, 2, 0, 0, 0, 3, 0, 4]);
    expect([...later.unbroken(5000).left]).toEqual([1, 2, 3, 0, 4]);
  });

  it("may not be too long, because then the page itself is too slow", () => {
    // Of ten seconds, it may lose three tenths.
    const sound = Array.from({ length: 10_000 }, () => 1);
    const lost = (length: number) => () =>
      heard(5000, sound, undefined, [{ at: 4000, length }]).unbroken(5000);
    expect(lost(290)).not.toThrow();
    expect(lost(310)).toThrow("All sound stood still for 0.31 of 10.0 seconds");
  });

  it("are still known when another page follows", () => {
    const both = heard(5000, [9, 9]).followedBy(
      heard(5003, [1, 0, 2], undefined, [{ at: 1, length: 1 }]),
    );
    expect([...both.unbroken(5000).left]).toEqual([9, 9, 0, 1, 2]);
  });
});
