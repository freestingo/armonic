import { describe, expect, it } from "vitest";
import { KEYS, keyName, touchFromPosition } from "~/piano/keys";
import { chooseRecording, releaseSeconds } from "~/piano/recordings";

describe("the keys", () => {
  it("are the 88 keys of a piano, 52 white and 36 black", () => {
    expect(KEYS).toHaveLength(88);
    expect(KEYS.filter((key) => key.black)).toHaveLength(36);
    expect([KEYS[0]?.name, KEYS.at(-1)?.name]).toEqual(["A0", "C8"]);
  });

  it.each([
    [21, "A0"],
    [60, "C4"],
    [66, "F♯4"],
    [70, "A♯4"],
    [108, "C8"],
  ])("name key %i %s", (midi, name) => {
    expect(keyName(midi)).toBe(name);
  });

  it("place every black key between its two white neighbours", () => {
    for (const key of KEYS.filter((k) => k.black)) {
      const left = KEYS.find((k) => k.midi === key.midi - 1);
      const right = KEYS.find((k) => k.midi === key.midi + 1);
      expect(key.left).toBeGreaterThan(left?.left ?? 1);
      expect(key.left + key.width).toBeLessThan((right?.left ?? 0) + (right?.width ?? 0));
    }
  });

  it("fill the keyboard from edge to edge", () => {
    const last = KEYS.at(-1);
    expect(KEYS[0]?.left).toBe(0);
    expect((last?.left ?? 0) + (last?.width ?? 0)).toBeCloseTo(1);
  });
});

describe("the touch", () => {
  it("gets stronger towards the front edge of a key, and stays playable at both ends", () => {
    expect(touchFromPosition(0)).toBeGreaterThanOrEqual(20);
    expect(touchFromPosition(0.5)).toBeGreaterThan(touchFromPosition(0.1));
    expect(touchFromPosition(1)).toBeGreaterThan(touchFromPosition(0.5));
    expect(touchFromPosition(5)).toBeLessThanOrEqual(127);
    expect(touchFromPosition(-5)).toBeGreaterThanOrEqual(1);
  });
});

describe("the choice of recording", () => {
  const everyTouch = Array.from({ length: 127 }, (_, i) => i + 1);

  it("plays every key at every touch in tune, from a recording at most two keys away", () => {
    for (const { midi } of KEYS) {
      for (const velocity of everyTouch) {
        const { recordedKey, speed } = chooseRecording(midi, velocity);
        expect(Math.abs(recordedKey - midi)).toBeLessThanOrEqual(2);
        expect(recordedKey + 12 * Math.log2(speed)).toBeCloseTo(midi, 6);
      }
    }
  });

  it("uses four different recordings from soft to loud", () => {
    const files = new Set(everyTouch.map((velocity) => chooseRecording(60, velocity).file));
    expect([...files]).toEqual(["pp-60", "mp-60", "mf-60", "ff-60"]);
  });

  it("gets louder with every step of the touch, over a wide range", () => {
    for (let velocity = 2; velocity <= 127; velocity++) {
      const [softer, louder] = [chooseRecording(60, velocity - 1), chooseRecording(60, velocity)];
      expect(louder.volume).toBeGreaterThan(softer.volume);
    }
    expect(chooseRecording(60, 127).volume).toBeCloseTo(1);
    expect(chooseRecording(60, 30).volume).toBeLessThan(0.1);
  });

  it("lets every note fade out instead of cutting it off", () => {
    for (const { midi } of KEYS) {
      expect(releaseSeconds(midi)).toBeGreaterThanOrEqual(0.15);
      expect(releaseSeconds(midi)).toBeLessThanOrEqual(1);
    }
  });
});
