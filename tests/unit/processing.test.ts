import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFolder } from "~/server/audio-folder";
import { type Database, openDatabase } from "~/server/database";
import { PROTOCOL, Processing } from "~/server/processing";
import { songs } from "~/server/schema";
import type { Kind, Stage } from "~/songs/song";

let database: Database;
let processing: Processing;
let outOfReach: string[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  database = openDatabase(":memory:");
  const folder = new AudioFolder(database, "/drive");
  outOfReach = [];
  vi.spyOn(folder, "isReachable").mockImplementation(async (path) => !outOfReach.includes(path));
  processing = new Processing(database, folder);
});
afterEach(() => {
  vi.useRealTimers();
  database.close();
});

const addSong = (
  id: string,
  minute: number,
  kind: Kind = "mix",
  stage?: Stage,
  folder = "/drive/stems",
) =>
  database.insert(songs).values({
    ...{ id, title: id, kind, format: "mp3", seconds: 1, folder },
    addedAt: new Date(2027, 0, 1, 12, minute),
    stage: stage ?? (kind === "mix" ? "separate" : "transcribe"),
  });
const half = { share: 0.5, secondsLeft: 60 };

describe("the work for the laptop", () => {
  it("comes in the order in which the songs were added", async () => {
    await addSong("second", 2, "solo");
    await addSong("first", 1);
    await addSong("done", 0, "mix", "done");
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({ song: "first", stage: "separate" });
    await database.update(songs).set({ stage: "done" });
    expect(await processing.nextStep(PROTOCOL)).toBeUndefined();
  });

  it("says which recording to use, and what to hand in: solo piano has nothing to isolate", async () => {
    await addSong("mix", 1);
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({
      ...{ recording: "original.mp3", results: ["backing.flac", "piano.flac"] },
    });
    await database.update(songs).set({ stage: "transcribe" });
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({
      ...{ recording: "piano.flac", results: ["piano.mid"] },
    });
    await database.delete(songs);
    await addSong("solo", 2, "solo");
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({
      ...{ recording: "original.mp3", results: ["piano.flac", "piano.mid"] },
    });
  });

  it("goes on with the step that wasn't finished when the laptop starts again", async () => {
    await addSong("first", 1, "mix", "transcribe");
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({ stage: "transcribe" });
    await processing.report("first", half);
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({ stage: "transcribe" });
  });

  it("isn't handed out if the laptop speaks another language", async () => {
    await addSong("first", 1);
    expect(await processing.nextStep(PROTOCOL - 1)).toBeUndefined();
    expect(processing.laptop()).toEqual({ status: "too old" });
    expect(await processing.nextStep(PROTOCOL + 1)).toBeUndefined();
    expect(processing.laptop()).toEqual({ status: "too new" });
  });

  it("waits while a song's folder can't be reached, and goes on with songs elsewhere", async () => {
    await addSong("first", 1, "mix", undefined, "/drive/old");
    await addSong("second", 2);
    outOfReach = ["/drive/old"];
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({ song: "second" });
    outOfReach = ["/drive/old", "/drive/stems"];
    expect(await processing.nextStep(PROTOCOL)).toBeUndefined();
    outOfReach = [];
    expect(await processing.nextStep(PROTOCOL)).toMatchObject({ song: "first" });
  });

  it("ends when the song was deleted in the meantime", async () => {
    await addSong("first", 1);
    expect(await processing.report("first", half)).toBe(true);
    await database.delete(songs);
    expect(await processing.report("first", half)).toBe(false);
    expect(processing.laptop()).toEqual({ status: "here", working: undefined });
  });
});

describe("the laptop", () => {
  it("starts the next step from the beginning", async () => {
    await addSong("first", 1);
    await processing.report("first", half);
    processing.stepEnded();
    expect(processing.laptop()).toEqual({ status: "here", working: undefined });
  });

  it("is away after half a minute without a word, and back with the next one", async () => {
    expect(processing.laptop()).toEqual({ status: "never seen" });
    await addSong("first", 1);
    await processing.report("first", half);
    expect(processing.laptop()).toEqual({ status: "here", working: { song: "first", ...half } });
    vi.advanceTimersByTime(31_000);
    expect(processing.laptop()).toEqual({ status: "away" });
    await processing.report("first", half);
    expect(processing.laptop().status).toBe("here");
  });
});
