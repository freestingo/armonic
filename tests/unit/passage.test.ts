import { describe, expect, it } from "vitest";
import type { Music } from "~/music/midi";
import { beginAt, endAt } from "~/music/passage";

const note = (start: number) => ({ key: 60, velocity: 80, start, end: start, silent: start });
const music: Music = { notes: [0.01, 1, 2, 2.3, 4, 9].map(note), pedal: [] };
const close = (value: number) => expect.closeTo(value, 6);

describe("marking a passage", () => {
  it("puts each mark right before the nearest note", () => {
    const marks = beginAt({}, music, 1.2);
    expect(marks).toEqual({ start: close(0.97) });
    expect(endAt(marks, music, 3.9)).toEqual({ start: close(0.97), end: close(3.97) });
    expect(endAt(marks, music, 2.16)).toEqual({ start: close(0.97), end: close(2.27) });
  });

  it("takes the place itself if there's no note nearby", () => {
    expect(beginAt({}, music, 6)).toEqual({ start: 6 });
    expect(endAt({ start: 6 }, music, 7.5)).toEqual({ start: 6, end: 7.5 });
  });

  it("never begins before the song", () => {
    expect(beginAt({}, music, 0)).toEqual({ start: 0 });
  });

  it("begins with the song if there's no beginning before the end", () => {
    expect(endAt({}, music, 4)).toEqual({ start: 0, end: close(3.97) });
    expect(endAt({ start: 6 }, music, 4)).toEqual({ start: 0, end: close(3.97) });
  });

  it("can begin somewhere else, but forgets an end that comes before that", () => {
    const passage = { start: 1, end: 4 };
    expect(beginAt(passage, music, 2)).toEqual({ start: close(1.97), end: 4 });
    expect(beginAt(passage, music, 9)).toEqual({ start: close(8.97) });
    expect(beginAt(passage, music, 4)).toEqual({ start: close(3.97) });
  });

  it("is never so short that it would only stutter", () => {
    expect(endAt({ start: 1.97 }, music, 2.3)).toEqual({ start: 0, end: close(2.27) });
    expect(endAt({}, music, 0)).toEqual({ start: 0, end: 0.5 });
  });
});
