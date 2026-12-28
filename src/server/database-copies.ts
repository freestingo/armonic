import { copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { AudioFolder } from "./audio-folder";
import type { Database } from "./database";

const FOLDER = "database-copies";
const HOUR = 3;
const KEEP = 14;
const TRY_AGAIN_AFTER = 10 * 60 * 1000;

/**
 * Copies the database to the folder with the audio files every night. After a night when that
 * wasn't possible, it happens as soon as it is.
 */
export class DatabaseCopies {
  readonly #database: Database;
  readonly #folder: AudioFolder;
  readonly #workplace: string;
  #timer: NodeJS.Timeout | undefined;
  #running: Promise<void> | undefined;

  /** `workplace` is a folder on the server's own disk, because SQLite can't trust network drives. */
  constructor(database: Database, folder: AudioFolder, workplace: string) {
    this.#database = database;
    this.#folder = folder;
    this.#workplace = workplace;
  }

  /** Makes last night's copy if there's none yet, and then one every night. */
  start(): Promise<void> {
    clearTimeout(this.#timer);
    // If it's time for the next copy before this check is over, the next one follows at once.
    const next = night(1).getTime();
    this.#running ??= this.#copyIfDue()
      .catch((error) => console.error("The database couldn't be copied:", error))
      .finally(() => {
        this.#running = undefined;
        const wait = Math.max(0, Math.min(next - Date.now(), TRY_AGAIN_AFTER));
        this.#timer = setTimeout(() => void this.start(), wait).unref();
      });
    return this.#running;
  }

  stop() {
    clearTimeout(this.#timer);
  }

  /** The days of all copies, such as 2026-12-25, oldest first. */
  async days(): Promise<string[]> {
    const folder = await this.#folder.state();
    if (folder.status !== "ready") {
      return [];
    }
    const names = await readdir(join(folder.path, FOLDER)).catch(() => []);
    return names.flatMap((name) => name.match(/^armonic-(\d{4}-\d\d-\d\d)\.db$/)?.[1] ?? []).sort();
  }

  async #copyIfDue() {
    const folder = await this.#folder.state();
    const lastNight = dayOf(night(0));
    if (folder.status !== "ready" || (await this.days()).includes(lastNight)) {
      return;
    }
    const target = (day: string) => join(folder.path, FOLDER, `armonic-${day}.db`);
    const copy = join(this.#workplace, "copy.db");
    await rm(copy, { force: true });
    this.#database.copyTo(copy);
    await mkdir(join(folder.path, FOLDER), { recursive: true });
    // It only gets its name once it's complete.
    await copyFile(copy, `${target(lastNight)}.part`);
    await rename(`${target(lastNight)}.part`, target(lastNight));
    await rm(copy);
    for (const day of (await this.days()).slice(0, -KEEP)) {
      await rm(target(day));
    }
  }
}

/** When the last night's copy was due, or the one that is that many nights later. */
function night(later: number): Date {
  const time = new Date();
  const day = time.getHours() < HOUR ? time.getDate() - 1 : time.getDate();
  return new Date(time.getFullYear(), time.getMonth(), day + later, HOUR);
}

function dayOf(time: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
}
