import { describe, expect, it } from "vitest";
import type { Laptop } from "~/server/processing";
import type { Song } from "~/songs/song";
import { statusOf, timeLeft } from "~/songs/status";

const song: Song = {
  ...{ id: "a", title: "A", kind: "mix", seconds: 1, addedBy: null, addedAt: new Date() },
  ...{ stage: "separate", problem: null },
};
const here: Laptop = { status: "here", working: { song: "a", share: 0.5, secondsLeft: 600 } };

describe("the status of a song", () => {
  it("says what the laptop is doing with it", () => {
    expect(statusOf(song, here)).toMatchObject({ doing: "Isolating the piano", share: 0.5 });
    expect(statusOf({ ...song, stage: "transcribe" }, here)).toMatchObject({
      doing: "Writing down the notes",
      timeLeft: "about 10 minutes left",
    });
  });

  it("is waiting while the laptop is away, or busy with another song", () => {
    expect(statusOf(song, { status: "away" })).toEqual({ kind: "waiting" });
    expect(statusOf({ ...song, id: "b" }, here)).toEqual({ kind: "waiting" });
  });

  it("shows the reason if it failed, whatever the laptop does", () => {
    expect(statusOf({ ...song, problem: "Too loud" }, here)).toEqual({
      kind: "failed",
      problem: "Too loud",
    });
  });
});

it("says roughly how much time is left", () => {
  const minutes = [0.9, 1, 1.4, 12.3, 59.4, 59.5, 66, 117, 124, 210];
  expect(minutes.map((some) => timeLeft(some * 60))).toEqual([
    "less than a minute left",
    "about 1 minute left",
    "about 1 minute left",
    "about 12 minutes left",
    "about 59 minutes left",
    "about 1 hour left",
    "about 1 h 10 min left",
    "about 2 hours left",
    "about 2 hours left",
    "about 3 h 30 min left",
  ]);
});
