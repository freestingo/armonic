import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { CHANGES } from "./schema";

export type Database = ReturnType<typeof openDatabase>;

/** Opens the database and brings it up to date. A missing one is created. */
export function openDatabase(file: string) {
  const sqlite = new DatabaseSync(file, { timeout: 5000 });
  try {
    sqlite.exec("PRAGMA journal_mode = WAL");
    update(sqlite);
  } catch (error) {
    sqlite.close();
    throw error;
  }
  // Drizzle has no driver for Node's own SQLite yet, only this way of connecting it.
  const queries = drizzle(async (query, values: SQLInputValue[], method) => {
    const statement = sqlite.prepare(query);
    if (method === "run") {
      statement.run(...values);
      return { rows: [] };
    }
    statement.setReturnArrays(true);
    // Drizzle expects a single row here if it asks for one, and nothing if there is none.
    const rows = method === "get" ? statement.get(...values) : statement.all(...values);
    return { rows: rows as unknown as unknown[][] };
  });
  return Object.assign(queries, {
    /** Writes a complete copy to a file that doesn't exist yet, even while songs are added. */
    copyTo: (target: string) => void sqlite.prepare("VACUUM INTO ?").run(target),
    close: () => sqlite.close(),
  });
}

function update(sqlite: DatabaseSync) {
  const done = Number(sqlite.prepare("PRAGMA user_version").get()?.user_version);
  if (done > CHANGES.length) {
    throw new Error("This database belongs to a newer version of Armonic");
  }
  // Each change happens completely or not at all, also if the power fails.
  for (const [index, change] of CHANGES.entries()) {
    if (index >= done) {
      sqlite.exec(`BEGIN; ${change} PRAGMA user_version = ${index + 1}; COMMIT;`);
    }
  }
}
