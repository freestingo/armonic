import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compare, shortcomings } from "../e2e/accuracy";
import { type Music, readMidi } from "../e2e/midi";

const known = readMidi(readFileSync("tests/songs/known.mid"));
/** What's wrong with a result that differs from the known notes like this. */
const judge = (change: Partial<Music>) => shortcomings(compare(known, { ...known, ...change }));

describe("the judge of the real models", () => {
  it("knows the notes and the pedal of the song that was made for it", () => {
    expect(known.notes).toHaveLength(62);
    expect(known.pedal).toHaveLength(4);
    const [first] = known.notes;
    expect(first?.start).toBeCloseTo(0.1, 1);
    expect(new Set(known.notes.map((note) => note.velocity)).size).toBeGreaterThan(30);
    expect(known.notes.every((note) => note.end > note.start && note.end < 10)).toBe(true);
  });

  it("accepts a perfect result, and small mistakes", () => {
    expect(judge({})).toEqual([]);
    const [extra] = known.notes;
    const notes = known.notes.slice(2).map((note, i) => ({
      ...note,
      start: note.start + (i % 2 ? 0.008 : -0.008),
      velocity: note.velocity + (i % 3) * 6 - 6,
    }));
    expect(judge({ notes: extra ? [...notes, { ...extra, key: 30 }] : [] })).toEqual([]);
  });

  it.each<[string, Partial<Music>, RegExp]>([
    ["missing notes", { notes: known.notes.slice(4) }, /^Only 58 of 62 notes/],
    [
      "notes that nobody played",
      { notes: [...known.notes, ...known.notes.slice(4, 8).map((n) => ({ ...n, key: 25 }))] },
      /^4 notes were invented/,
    ],
    [
      "notes that come too late",
      { notes: known.notes.map((n) => ({ ...n, start: n.start + 0.012 })) },
      /^Notes are 12.0 ms early or late/,
    ],
    [
      "notes that are far too short",
      { notes: known.notes.map((n) => ({ ...n, end: n.start + 0.01 })) },
      /^Notes are 0\.\d\d s too long or too short/,
    ],
    [
      "the wrong keys",
      { notes: known.notes.map((n) => ({ ...n, key: n.key + 1 })) },
      /^None of the 62 notes were found$/,
    ],
    [
      "the same touch everywhere",
      { notes: known.notes.map((n) => ({ ...n, velocity: 100 })) },
      /^The touch only agrees by 0.00/,
    ],
    [
      "a touch that has nothing to do with the real one",
      { notes: known.notes.map((n, i) => ({ ...n, velocity: 40 + ((i * 37) % 80) })) },
      /^The touch only agrees by/,
    ],
    ["no pedal", { pedal: [] }, /^The pedal is only right \d+% of the time/],
    ["a pedal that's always down", { pedal: [{ start: 0, end: 10 }] }, /^The pedal is only right/],
  ])("refuses %s", (_, change, problem) => {
    const problems = judge(change);
    expect(problems.some((found) => problem.test(found))).toBe(true);
  });

  it("refuses an empty result", () => {
    expect(judge({ notes: [], pedal: [] })).toEqual(["None of the 62 notes were found"]);
  });
});

describe("reading MIDI files", () => {
  /** A file with one track. A quarter note lasts 100 ticks, and half a second unless it says so. */
  const midi = (...track: number[]) =>
    Buffer.from([
      ...[...Buffer.from("MThd"), 0, 0, 0, 6, 0, 0, 0, 1, 0, 100],
      ...[...Buffer.from("MTrk"), 0, 0, 0, track.length, ...track],
    ]);

  it("follows the tempo, long pauses, and events without a status of their own", () => {
    const music = readMidi(
      midi(
        ...[0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40], // one second per quarter
        ...[0x81, 0x48, 0x90, 60, 80], // after 200 ticks
        ...[50, 64, 90], // the status is left out
        ...[50, 60, 0], // velocity 0 means that the key was released
        ...[0, 0x80, 64, 0],
        ...[0, 0xff, 0x2f, 0],
      ),
    );
    expect(music.notes).toEqual([
      { key: 60, velocity: 80, start: 2, end: 3 },
      { key: 64, velocity: 90, start: 2.5, end: 3 },
    ]);
  });

  it("knows when the pedal is down", () => {
    const music = readMidi(
      midi(
        ...[0, 0xb0, 64, 100],
        ...[100, 64, 127],
        ...[100, 64, 10],
        ...[0, 0xc0, 0, 0, 0xb0, 7, 9],
      ),
    );
    expect(music.pedal).toEqual([{ start: 0, end: 1 }]);
  });
});
