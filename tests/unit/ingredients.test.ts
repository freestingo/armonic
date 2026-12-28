import { describe, expect, it } from "vitest";
import { volumesOf } from "../e2e/ingredients";
import { Heard } from "../e2e/sound";

const RATE = 48_000;
const tone = (pitch: number) =>
  Float32Array.from({ length: 1000 }, (_, i) => Math.sin((2 * Math.PI * pitch * i) / RATE));

describe("the volumes of known recordings", () => {
  it("are exact, also if someone listens from a moment between two samples", () => {
    const [high, low] = [tone(5000), tone(3000)];
    const both = high.map((value, i) => 0.6 * value + 0.2 * (low[i] ?? 0));
    // Times like this one are so large that they're only exact to about a hundredth of a sample.
    const startedAt = Date.UTC(2026, 11, 28, 9, 30);
    const measured = Array.from({ length: 1000 }, (_, place) => {
      const sound = new Float32Array(2000);
      sound.set(both, place);
      const side = Buffer.from(sound.buffer).toString("base64");
      const about = { rate: RATE, startedAt, presses: [], delays: [], latency: 0, pauses: [] };
      const heard = new Heard({ ...about, left: side, right: side });
      const began = startedAt + (place / RATE) * 1000;
      const part = { from: 100.5 / RATE, to: 900 / RATE };
      return volumesOf([high, low], { heard, began, ...part }).volumes;
    });
    const isWrong = ([first = 0, second = 0]: number[]) =>
      Math.abs(first - 0.6) > 0.0001 || Math.abs(second - 0.2) > 0.0001;
    expect(measured.filter(isWrong)).toEqual([]);
  });
});
