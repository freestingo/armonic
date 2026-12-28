import { describe, expect, it } from "vitest";
import { Heard } from "../e2e/sound";

const RATE = 1000;
function heard(startedAt: number, left: number[], right = left) {
  const [a, b] = [left, right].map((side) =>
    Buffer.from(Float32Array.from(side).buffer).toString("base64"),
  );
  const about = { rate: RATE, startedAt, presses: [], delays: [], latency: 0 };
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
