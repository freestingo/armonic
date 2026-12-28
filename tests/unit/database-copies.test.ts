import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFolder } from "~/server/audio-folder";
import { type Database, openDatabase } from "~/server/database";
import { DatabaseCopies } from "~/server/database-copies";
import { settings } from "~/server/schema";

let base: string;
let root: string;
let database: Database;
let folder: AudioFolder;
let copies: DatabaseCopies;
beforeEach(async () => {
  // Only the clock is made up. Files need real time.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  base = await mkdtemp(join(tmpdir(), "armonic-copies-"));
  root = join(base, "drive");
  database = openDatabase(join(base, "armonic.db"));
  folder = new AudioFolder(database, root);
  await folder.choose("stems");
  copies = new DatabaseCopies(database, folder, base);
});
afterEach(async () => {
  copies.stop();
  vi.useRealTimers();
  database.close();
  await rm(base, { recursive: true });
});

const files = () => readdir(join(root, "stems", "database-copies")).catch(() => []);
/** Lets the clock run on, and then gives the files as much real time as they need. */
async function waitUntil(time: string) {
  await vi.advanceTimersByTimeAsync(Date.parse(time) - Date.now());
  // The first one may only wait for a check that began before that time.
  await copies.start();
  await copies.start();
}

describe("the copies of the database", () => {
  it("are made every night at three", async () => {
    vi.setSystemTime(new Date(2027, 2, 14, 12));
    await copies.start();
    expect(await copies.days()).toEqual(["2027-03-14"]);
    await waitUntil("2027-03-15T02:59:00");
    expect(await copies.days()).toEqual(["2027-03-14"]);
    await waitUntil("2027-03-15T03:00:00");
    expect(await copies.days()).toEqual(["2027-03-14", "2027-03-15"]);
    await waitUntil("2027-03-15T23:59:00");
    expect(await copies.days()).toHaveLength(2);
    await waitUntil("2027-03-16T03:00:00");
    expect(await copies.days()).toEqual(["2027-03-14", "2027-03-15", "2027-03-16"]);
  });

  it("aren't late if three o'clock comes in the middle of a check", async () => {
    vi.setSystemTime(new Date(2027, 2, 14, 12));
    await copies.start();
    vi.setSystemTime(new Date(2027, 2, 15, 2, 59, 59, 990));
    const state = await folder.state();
    const look = vi.spyOn(folder, "state");
    look.mockResolvedValueOnce(state).mockImplementationOnce(async () => {
      vi.setSystemTime(new Date(2027, 2, 15, 3, 0, 0, 10));
      return state;
    });
    await copies.start();
    expect(await copies.days()).toEqual(["2027-03-14"]);
    // Nobody asks for the next check. It follows by itself, and not only ten minutes later.
    const start = vi.spyOn(copies, "start");
    await vi.advanceTimersByTimeAsync(1000);
    expect(start).toHaveBeenCalledTimes(1);
    await copies.start();
    expect(await copies.days()).toEqual(["2027-03-14", "2027-03-15"]);
  });

  it("happen by themselves, without anyone asking", async () => {
    vi.setSystemTime(new Date(2027, 2, 14, 12));
    await copies.start();
    const start = vi.spyOn(copies, "start");
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(start).toHaveBeenCalled();
  });

  it("are kept for the last 14 nights, and nothing else in the folder is touched", async () => {
    await mkdir(join(root, "stems", "database-copies"), { recursive: true });
    await writeFile(join(root, "stems", "database-copies", "my notes.db"), "");
    for (let day = 1; day <= 16; day++) {
      vi.setSystemTime(new Date(2027, 2, day, 4));
      await copies.start();
    }
    expect(await copies.days()).toHaveLength(14);
    expect((await copies.days())[0]).toBe("2027-03-03");
    expect(await files()).toContain("my notes.db");
    expect(await files()).toHaveLength(15);
  });

  it("are made later if the folder can't be reached at night", async () => {
    vi.setSystemTime(new Date(2027, 2, 14, 12));
    await copies.start();
    await rename(root, join(base, "gone"));
    await waitUntil("2027-03-15T03:00:00");
    await rename(join(base, "gone"), root);
    expect(await copies.days()).toEqual(["2027-03-14"]);
    await waitUntil("2027-03-15T09:30:00");
    expect(await copies.days()).toEqual(["2027-03-14", "2027-03-15"]);
  });

  it("contain everything up to that moment", async () => {
    vi.setSystemTime(new Date(2027, 2, 14, 12));
    await database.insert(settings).values({ name: "a", value: "1" });
    await copies.start();
    const copy = new DatabaseSync(join(root, "stems", "database-copies", "armonic-2027-03-14.db"), {
      readOnly: true,
    });
    expect(copy.prepare("SELECT value FROM settings WHERE name = 'a'").get()).toEqual({
      value: "1",
    });
    copy.close();
    expect(await readdir(base)).not.toContain("copy.db");
  });
});
