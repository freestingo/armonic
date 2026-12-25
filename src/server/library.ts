import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { desc, eq, inArray } from "drizzle-orm";
import type { Problem } from "~/songs/audio-file";
import type { Kind, Song } from "~/songs/song";
import { type AudioFolder, reason } from "./audio-folder";
import type { Database } from "./database";
import { songs } from "./schema";
import { checkStoredFile } from "./stored-file";

type NewSong = {
  /** The name of the file, for songs that don't know their title. */
  name: string;
  kind: Kind;
  addedBy: string | undefined;
  data: ReadableStream<Uint8Array>;
  /** How many bytes should arrive. If fewer do, the connection broke. */
  size: number;
};
type Refusal = Problem & { because: "file" | "folder" };

const UNFINISHED = ".part";

/** All songs. Each one has a folder of its own, named after its number, for all its files. */
export class Library {
  readonly #database: Database;
  readonly #folder: AudioFolder;
  /** The folders of songs that are being uploaded right now. */
  readonly #arriving = new Set<string>();

  constructor(database: Database, folder: AudioFolder) {
    this.#database = database;
    this.#folder = folder;
  }

  /** The newest ones first. */
  songs(): Promise<Song[]> {
    const { id, title, kind, seconds, addedBy, addedAt } = songs;
    return this.#database
      .select({ id, title, kind, seconds, addedBy, addedAt })
      .from(songs)
      .orderBy(desc(addedAt));
  }

  /** Nothing is left of a song that doesn't arrive completely, or that Armonic doesn't take. */
  async add({ name, kind, addedBy, data, size }: NewSong): Promise<{ id: string } | Refusal> {
    const folder = await this.#folder.state();
    if (folder.status !== "ready") {
      return {
        because: "folder",
        problem: "Armonic can't reach the folder for its audio files, so it can't add songs now.",
      };
    }
    const id = randomBytes(6).toString("hex");
    const place = join(folder.path, id);
    const unfinished = place + UNFINISHED;
    this.#arriving.add(unfinished);
    try {
      await mkdir(unfinished);
      const file = join(unfinished, "upload");
      await pipeline(data, createWriteStream(file, { flush: true }));
      if ((await stat(file)).size !== size) {
        return {
          because: "file",
          problem: "The file didn't arrive completely, so it wasn't added.",
        };
      }
      const checked = await checkStoredFile(file, name);
      if ("problem" in checked) {
        return { because: "file", ...checked };
      }
      await rename(file, join(unfinished, `original.${checked.format}`));
      await rename(unfinished, place);
      await this.#database
        .insert(songs)
        .values({ id, kind, addedBy, addedAt: new Date(), folder: folder.path, ...checked });
      return { id };
    } catch (error) {
      await remove(place);
      return { because: "folder", problem: `The song couldn't be saved. ${reason(error)}` };
    } finally {
      await remove(unfinished);
      this.#arriving.delete(unfinished);
    }
  }

  /** Deletes a song and its files. If that doesn't work, it stays in the list to try again. */
  async delete(id: string): Promise<Problem | undefined> {
    const [song] = await this.#database.select().from(songs).where(eq(songs.id, id));
    if (!song) {
      return undefined; // Someone else was faster.
    }
    if (!(await this.#folder.isReachable(song.folder))) {
      return { problem: `The song can't be deleted now, because ${song.folder} can't be reached.` };
    }
    try {
      await rm(join(song.folder, id), { recursive: true, force: true });
    } catch (error) {
      return { problem: `The song's files couldn't be deleted. ${reason(error)}` };
    }
    await this.#database.delete(songs).where(eq(songs.id, id));
    return undefined;
  }

  /** Songs that were moved on the server by hand are found again in the folder they are in now. */
  async findSongsIn(folder: string) {
    const here = (await readdir(folder)).filter((name) => /^[0-9a-f]{12}$/.test(name));
    await this.#database.update(songs).set({ folder }).where(inArray(songs.id, here));
  }

  /** Clears up after uploads that were interrupted because Armonic stopped. */
  async clearUnfinished() {
    const folder = await this.#folder.state();
    if (folder.status === "ready") {
      const names = await readdir(folder.path);
      const unfinished = names
        .filter((name) => /^[0-9a-f]{12}\.part$/.test(name))
        .map((name) => join(folder.path, name))
        .filter((path) => !this.#arriving.has(path));
      await Promise.all(unfinished.map(remove));
    }
  }
}

const remove = (path: string) => rm(path, { recursive: true, force: true }).catch(() => {});
