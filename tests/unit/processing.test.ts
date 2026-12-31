import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFolder } from "~/server/audio-folder";
import { type Database, openDatabase } from "~/server/database";
import { PROTOCOL, Processing, type Sender } from "~/server/processing";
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
/** The first workers don't say anything about their laptop. */
const only = { name: "", hasCard: false };
const fast = { name: "Fast laptop", hasCard: true };
const slow = { name: "Slow laptop", hasCard: false };

describe("the work for a laptop", () => {
  it("comes in the order in which the songs were added", async () => {
    await addSong("second", 2, "solo");
    await addSong("first", 1);
    await addSong("done", 0, "mix", "done");
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({
      song: "first",
      stage: "separate",
    });
    await database.update(songs).set({ stage: "done" });
    expect(await processing.nextStep(only, PROTOCOL)).toBeUndefined();
  });

  it("says which recording to use, and what to hand in: solo piano has nothing to isolate", async () => {
    await addSong("mix", 1);
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({
      ...{ recording: "original.mp3", results: ["backing.flac", "piano.flac"] },
    });
    await database.update(songs).set({ stage: "transcribe" });
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({
      ...{ recording: "piano.flac", results: ["piano.mid"] },
    });
    await database.delete(songs);
    await addSong("solo", 2, "solo");
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({
      ...{ recording: "original.mp3", results: ["piano.flac", "piano.mid"] },
    });
  });

  it("goes on with the step that wasn't finished when the laptop starts again", async () => {
    await addSong("first", 1, "mix", "transcribe");
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({ stage: "transcribe" });
    await processing.report(only, "first", half);
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({ stage: "transcribe" });
  });

  it("isn't handed out if the laptop speaks another language", async () => {
    await addSong("first", 1);
    expect(await processing.nextStep(only, PROTOCOL - 1)).toBeUndefined();
    expect(processing.laptops()).toEqual([{ name: "", status: "too old" }]);
    expect(await processing.nextStep(only, PROTOCOL + 1)).toBeUndefined();
    expect(processing.laptops()).toEqual([{ name: "", status: "too new" }]);
  });

  it("waits while a song's folder can't be reached, and goes on with songs elsewhere", async () => {
    await addSong("first", 1, "mix", undefined, "/drive/old");
    await addSong("second", 2);
    outOfReach = ["/drive/old"];
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({ song: "second" });
    outOfReach = ["/drive/old", "/drive/stems"];
    expect(await processing.nextStep(only, PROTOCOL)).toBeUndefined();
    outOfReach = [];
    expect(await processing.nextStep(only, PROTOCOL)).toMatchObject({ song: "first" });
  });

  it("ends when the song was deleted in the meantime", async () => {
    await addSong("first", 1);
    expect(await processing.report(only, "first", half)).toBe(true);
    await database.delete(songs);
    expect(await processing.report(only, "first", half)).toBe(false);
    expect(processing.laptops()).toEqual([{ name: "", status: "here" }]);
  });
});

describe("a laptop", () => {
  it("starts the next step from the beginning", async () => {
    await addSong("first", 1);
    await processing.report(only, "first", half);
    processing.stepEnded(only, "first");
    expect(processing.laptops()).toEqual([{ name: "", status: "here" }]);
  });

  it("is away after half a minute without a word, and back with the next one", async () => {
    expect(processing.laptops()).toEqual([]);
    await addSong("first", 1);
    await processing.report(only, "first", half);
    const working = { song: "first", stage: "separate", ...half };
    expect(processing.laptops()).toEqual([{ name: "", status: "here", working }]);
    vi.advanceTimersByTime(31_000);
    expect(processing.laptops()).toEqual([{ name: "", status: "away" }]);
    await processing.report(only, "first", half);
    expect(processing.laptops()).toMatchObject([{ status: "here" }]);
  });

  it("is forgotten after a week without a word, because it may have another name by then", async () => {
    await processing.nextStep(only, PROTOCOL);
    const week = 7 * 24 * 60 * 60 * 1000;
    vi.advanceTimersByTime(week - 1);
    expect(processing.laptops()).toEqual([{ name: "", status: "away" }]);
    vi.advanceTimersByTime(1);
    expect(processing.laptops()).toEqual([]);
    await processing.nextStep(only, PROTOCOL);
    expect(processing.laptops()).toEqual([{ name: "", status: "here" }]);
  });

  it("is on its song from the moment when it gets it", async () => {
    await addSong("first", 1);
    await processing.nextStep(only, PROTOCOL);
    const working = { song: "first", stage: "separate", share: 0, secondsLeft: undefined };
    expect(processing.laptops()).toEqual([{ name: "", status: "here", working }]);
  });
});

describe("two laptops", () => {
  /** Asks for work, and says which song it is. */
  const ask = async (laptop: Sender, { protocol = PROTOCOL, isBusy = false } = {}) =>
    (await processing.nextStep(laptop, protocol, isBusy))?.song;
  const report = (laptop: Sender, song: string, secondsLeft: number) =>
    processing.report(laptop, song, { share: 0.5, secondsLeft });
  const toNotes = () => database.update(songs).set({ stage: "transcribe" });
  /** What the pages would show about each of them. */
  const shown = () => processing.laptops().map(({ status, working }) => working?.song ?? status);

  it("leave the songs to the one with a graphics card, and the other one rests", async () => {
    await addSong("first", 1);
    await addSong("second", 2);
    await ask(fast);
    processing.stepEnded(fast, "first");
    expect(await ask(slow)).toBeUndefined();
    expect(await ask(fast)).toBe("first");
    expect(await ask(slow)).toBeUndefined();
    expect(shown()).toEqual(["first", "here"]);
  });

  it.each([fast, slow])("both work if they're equal, like a $name and its twin", async (one) => {
    const twin = { ...one, name: "Twin" };
    await addSong("first", 1);
    // Not on the same song, even if they ask at the same moment.
    expect(await Promise.all([ask(one), ask(twin)])).toEqual(["first", undefined]);
    await addSong("second", 2);
    expect(await ask(twin)).toBe("second");
    expect(shown()).toEqual(["first", "second"]);
  });

  it.each([
    ["is away", () => vi.advanceTimersByTime(31_000)],
    ["needs its graphics card for something else", () => ask(fast, { isBusy: true })],
    ["has to update itself first", () => ask(fast, { protocol: PROTOCOL - 1 })],
  ])("stand in for each other: the slower one works while the faster one %s", async (_, stop) => {
    await ask(fast);
    await addSong("first", 1);
    expect(await ask(slow)).toBeUndefined();
    await stop();
    expect(await ask(slow)).toBe("first");
    // And when it's back, it gets the next one.
    await addSong("second", 2);
    expect(await ask(fast)).toBe("second");
  });

  it("finish a song that they have begun, even if the faster one is back", async () => {
    await addSong("first", 1);
    await addSong("second", 2);
    expect([await ask(slow), await ask(fast)]).toEqual(["first", "second"]);
    await toNotes();
    processing.stepEnded(slow, "first");
    expect(await ask(slow)).toBe("first");
    await database.update(songs).set({ stage: "done" }).where(eq(songs.id, "first"));
    processing.stepEnded(slow, "first");
    await addSong("third", 3);
    expect(await ask(slow)).toBeUndefined();
  });

  it("take over from each other after half a minute, and begin with the step that's left", async () => {
    await addSong("first", 1);
    await ask(fast);
    await toNotes();
    processing.stepEnded(fast, "first");
    await ask(fast);
    vi.advanceTimersByTime(29_000);
    expect(await ask(slow)).toBeUndefined();
    vi.advanceTimersByTime(2000);
    expect(await processing.nextStep(slow, PROTOCOL)).toMatchObject({
      ...{ song: "first", stage: "transcribe" },
    });
    expect(shown()).toEqual(["away", "first"]);
  });

  it("go on with the one that will be done first, if both have the same song", async () => {
    await addSong("first", 1);
    await ask(fast);
    vi.advanceTimersByTime(31_000);
    await ask(slow);
    expect(await report(slow, "first", 100)).toBe(true);
    vi.advanceTimersByTime(20_000);
    // The slow one needs 80 seconds more by now, as long as nobody hears anything else.
    expect(await report(fast, "first", 80)).toBe(false);
    expect(shown()).toEqual(["here", "first"]);
    // It hasn't stopped yet. But even if it's faster now, it only goes on after asking again.
    expect(await report(fast, "first", 10)).toBe(false);
    expect(await ask(fast)).toBeUndefined();
    expect(await report(slow, "first", 80)).toBe(true);

    expect(await report(fast, "first", 79)).toBe(true);
    expect(shown()).toEqual(["first", "here"]);
    expect(await report(slow, "first", 1)).toBe(false);
    expect(await report(fast, "first", 79)).toBe(true);
  });

  it("don't disturb each other with a step that's over", async () => {
    await addSong("first", 1);
    await ask(fast);
    vi.advanceTimersByTime(31_000);
    await ask(slow);
    // The fast one is back. But the slow one was already handing in its results.
    expect(await report(fast, "first", 10)).toBe(true);
    await toNotes();
    processing.stepEnded(slow, "first");
    expect(await ask(slow)).toBe("first");
    expect(await report(fast, "first", 1)).toBe(false);
    expect(shown()).toEqual(["here", "first"]);
  });

  it("are both back after a restart of Armonic, and still only one works on the song", async () => {
    await addSong("first", 1);
    // The fast one is in the middle of it, but Armonic doesn't know that yet.
    expect(await ask(slow)).toBe("first");
    expect(await report(slow, "first", 600)).toBe(true);
    expect(await report(fast, "first", 60)).toBe(true);
    expect(await report(slow, "first", 595)).toBe(false);
    expect(await ask(slow)).toBeUndefined();
    expect(shown()).toEqual(["here", "first"]);
  });
});
