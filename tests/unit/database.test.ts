import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getTableColumns, getTableName } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "~/server/database";
import { CHANGES, settings, songs } from "~/server/schema";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "armonic-database-"));
});
afterEach(() => rm(folder, { recursive: true, maxRetries: 5 }));

describe("the database", () => {
  it("has the tables and columns that the queries expect", () => {
    const file = join(folder, "armonic.db");
    openDatabase(file).close();
    const sqlite = new DatabaseSync(file);
    for (const table of [songs, settings]) {
      const found = sqlite.prepare(`PRAGMA table_info(${getTableName(table)})`).all();
      const expected = Object.values(getTableColumns(table)).map((column) => ({
        name: column.name,
        type: column.getSQLType().toUpperCase(),
        required: column.notNull,
      }));
      expect(
        found.map(({ name, type, notnull, pk }) => ({
          name,
          type,
          required: Boolean(notnull || pk),
        })),
      ).toEqual(expected);
    }
    sqlite.close();
  });

  it("keeps what's in it when a new version opens it", async () => {
    const file = join(folder, "armonic.db");
    const before = openDatabase(file);
    await before.insert(settings).values({ name: "a", value: "1" });
    before.close();
    const after = openDatabase(file);
    expect(await after.select().from(settings)).toEqual([{ name: "a", value: "1" }]);
    after.close();
  });

  it("lets the songs wait for the laptop that were added before there was one", async () => {
    const file = join(folder, "armonic.db");
    const sqlite = new DatabaseSync(file);
    sqlite.exec(`${CHANGES[0]} PRAGMA user_version = 1;
      INSERT INTO songs VALUES ('a', 'A mix', 'mix', 'mp3', 60, 'Ada', 1, '/drive');
      INSERT INTO songs VALUES ('b', 'Solo piano', 'solo', 'mp3', 60, NULL, 2, '/drive');`);
    sqlite.close();
    const database = openDatabase(file);
    expect(await database.select().from(songs)).toMatchObject([
      { title: "A mix", addedBy: "Ada", stage: "separate", problem: null },
      { title: "Solo piano", addedBy: null, stage: "transcribe", problem: null },
    ]);
    database.close();
  });

  it("sends finished solo piano through the laptop once more, which now saves it as FLAC", async () => {
    const file = join(folder, "armonic.db");
    const sqlite = new DatabaseSync(file);
    sqlite.exec(`${CHANGES[0]} ${CHANGES[1]} PRAGMA user_version = 2;`);
    const add = sqlite.prepare(
      "INSERT INTO songs VALUES (?, ?, ?, 'mp3', 60, NULL, ?, '/drive', ?, ?)",
    );
    add.run("a", "Mix", "mix", 1, "done", null);
    add.run("b", "Solo", "solo", 2, "done", null);
    add.run("c", "New solo", "solo", 3, "transcribe", null);
    add.run("d", "Failed solo", "solo", 4, "transcribe", "It's too quiet");
    sqlite.close();
    const database = openDatabase(file);
    expect(await database.select().from(songs)).toMatchObject([
      { title: "Mix", stage: "done" },
      { title: "Solo", stage: "transcribe", problem: null },
      { title: "New solo", stage: "transcribe" },
      { title: "Failed solo", stage: "transcribe", problem: "It's too quiet" },
    ]);
    database.close();
    // Only once: the next time, they have what they need.
    const later = openDatabase(file);
    await later.update(songs).set({ stage: "done" });
    later.close();
    const again = openDatabase(file);
    expect((await again.select().from(songs)).map(({ stage }) => stage)).toEqual(
      Array(4).fill("done"),
    );
    again.close();
  });

  it("isn't touched by a version that is too old for it", () => {
    const file = join(folder, "armonic.db");
    openDatabase(file).close();
    const sqlite = new DatabaseSync(file);
    sqlite.exec(`PRAGMA user_version = ${CHANGES.length + 1}`);
    sqlite.close();
    expect(() => openDatabase(file)).toThrow("newer version");
  });

  it("can be copied while it's in use, as a single file that opens on its own", async () => {
    const database = openDatabase(join(folder, "armonic.db"));
    await database.insert(settings).values({ name: "a", value: "1" });
    database.copyTo(join(folder, "copy.db"));
    await database.insert(settings).values({ name: "b", value: "2" });
    const copy = new DatabaseSync(join(folder, "copy.db"), { readOnly: true });
    expect(copy.prepare("SELECT name FROM settings").all()).toEqual([{ name: "a" }]);
    copy.close();
    database.close();
  });
});
