import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { AudioFormat } from "~/songs/audio-file";
import type { Kind } from "~/songs/song";

/** What the queries know about the tables. The tables themselves are made by CHANGES. */
export const songs = sqliteTable("songs", {
  id: text().primaryKey(),
  title: text().notNull(),
  kind: text().$type<Kind>().notNull(),
  format: text().$type<AudioFormat>().notNull(),
  seconds: real().notNull(),
  /** Unknown if the song didn't come through Tailscale. */
  addedBy: text("added_by"),
  addedAt: integer("added_at", { mode: "timestamp_ms" }).notNull(),
  /** The folder for the audio files at that time. The song has a folder of its own inside it. */
  folder: text().notNull(),
});

export const settings = sqliteTable("settings", {
  name: text().primaryKey(),
  value: text().notNull(),
});

/**
 * Every change to the database so far, oldest first. A new version of Armonic runs the ones that
 * a database hasn't had yet. Only ever add to the end, because the others have already happened.
 */
export const CHANGES = [
  `CREATE TABLE songs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('mix', 'solo')),
    format TEXT NOT NULL,
    seconds REAL NOT NULL,
    added_by TEXT,
    added_at INTEGER NOT NULL,
    folder TEXT NOT NULL
  ) STRICT;
  CREATE TABLE settings (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;`,
];
