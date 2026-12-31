import { hash, randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { desc, eq, inArray } from "drizzle-orm";
import type { Problem } from "~/songs/audio-file";
import { type Kind, RESULTS, type Song, type Step, tidyTitle } from "~/songs/song";
import { type AudioFolder, reason } from "./audio-folder";
import type { Database } from "./database";
import { songs } from "./schema";
import { checkStoredFile, store } from "./stored-file";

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
type Unfinished = Problem & { because: "step" | "results" | "folder" };
type Found = NonNullable<Awaited<ReturnType<Library["find"]>>>;

const UNFINISHED = ".part";
/** All results of a step wait here until each of them is in its place. */
const COMPLETE = `complete${UNFINISHED}`;
const OVER: Unfinished = {
  because: "step",
  problem: "The song isn't at this step any more.",
};

/** What the pages get to know about a song. */
const FOR_PAGES = {
  id: songs.id,
  title: songs.title,
  kind: songs.kind,
  seconds: songs.seconds,
  addedBy: songs.addedBy,
  addedAt: songs.addedAt,
  stage: songs.stage,
  problem: songs.problem,
};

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
    return this.#database.select(FOR_PAGES).from(songs).orderBy(desc(songs.addedAt));
  }

  /** One of them, unless it was deleted. */
  async song(id: string): Promise<Song | undefined> {
    const [song] = await this.#database.select(FOR_PAGES).from(songs).where(eq(songs.id, id));
    return song;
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
      await store(data, file);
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
      await this.#database.insert(songs).values({
        ...{ id, kind, addedBy, addedAt: new Date(), folder: folder.path, ...checked },
        stage: kind === "mix" ? "separate" : "transcribe",
      });
      return { id };
    } catch (error) {
      await remove(place);
      return { because: "folder", problem: `The song couldn't be saved. ${reason(error)}` };
    } finally {
      await remove(unfinished);
      this.#arriving.delete(unfinished);
    }
  }

  /** The song with this number, and where its files are. */
  async find(id: string) {
    const [song] = await this.#database.select().from(songs).where(eq(songs.id, id));
    return song && { ...song, place: join(song.folder, id) };
  }

  /**
   * Takes a result from a laptop. It only gets its name once it has arrived completely. Until the
   * step is over, each laptop's results stay in a folder of their own, because two laptops may be
   * working on the same step.
   */
  async saveResult(
    song: Found,
    laptop: string,
    name: string,
    data: ReadableStream<Uint8Array>,
    size: number,
  ): Promise<Unfinished | undefined> {
    const folder = placeOfResults(song, laptop);
    if (!resultsOf(song).includes(name)) {
      await remove(folder); // Another laptop was faster, so nobody needs the others either.
      return OVER;
    }
    const file = join(folder, name);
    try {
      // If someone has just deleted the song, this fails, so that its folder doesn't come back.
      await mkdir(folder).catch(unless("EEXIST"));
      await store(data, file + UNFINISHED);
      if ((await stat(file + UNFINISHED)).size !== size) {
        return { because: "folder", problem: "The file didn't arrive completely." };
      }
      await rename(file + UNFINISHED, file);
      return undefined;
    } catch (error) {
      return { because: "folder", problem: reason(error) };
    } finally {
      await remove(file + UNFINISHED);
    }
  }

  /**
   * Goes on to the next step, if a laptop has handed in everything that this one makes. If two of
   * them are done at the same moment, the second one has to wait, and hears that it's too late.
   */
  finishStep(id: string, step: Step, laptop: string): Promise<Unfinished | undefined> {
    return navigator.locks.request(`finish ${id}`, async () => {
      const song = await this.find(id);
      if (song?.stage !== step) {
        if (song) {
          await remove(placeOfResults(song, laptop));
        }
        return OVER;
      }
      try {
        if (!(await putInPlace(song, placeOfResults(song, laptop)))) {
          return { because: "results", problem: "Some results of this step are missing." };
        }
      } catch (error) {
        return { because: "folder", problem: reason(error) };
      }
      const stage = step === "separate" ? "transcribe" : "done";
      await this.#database.update(songs).set({ stage }).where(eq(songs.id, id));
      return undefined;
    });
  }

  /** Notes why a step failed, or that it should be tried again. */
  async setProblem(id: string, problem: string | null) {
    await this.#database.update(songs).set({ problem }).where(eq(songs.id, id));
  }

  /** Its files are named after its number, so they stay as they are. */
  async rename(id: string, title: string): Promise<Problem | undefined> {
    const tidy = tidyTitle(title);
    if (!tidy) {
      return { problem: "A song needs a name." };
    }
    const renamed = await this.#database
      .update(songs)
      .set({ title: tidy })
      .where(eq(songs.id, id))
      .returning({ id: songs.id });
    return renamed.length > 0 ? undefined : { problem: "Someone has deleted this song." };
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

/** What a laptop should hand in at the moment. */
const resultsOf = ({ kind, stage }: Found) => (stage === "done" ? [] : RESULTS[kind][stage]);

/** A laptop's name can have any characters in it, so the folder gets a number made from it. */
const placeOfResults = ({ place }: Found, laptop: string) =>
  join(place, hash("sha256", laptop).slice(0, 12) + UNFINISHED);

/**
 * Moves the results of the current step from a laptop's folder to the song's other files, unless
 * one is missing. They only move together: if something goes wrong in the middle, the next attempt
 * first moves the rest of them, even if it's for another laptop. So files of two never mix.
 */
async function putInPlace(song: Found, folder: string): Promise<boolean> {
  const { place } = song;
  const [results, complete] = [resultsOf(song), join(place, COMPLETE)];
  await move(results, complete, place);
  const inPlace = await list(place);
  // That's all of them or none, unless an older version of Armonic has already put one there.
  const missing = results.filter((name) => !inPlace.includes(name));
  if (missing.length > 0) {
    const handedIn = await list(folder);
    if (!missing.every((name) => handedIn.includes(name))) {
      return false;
    }
    await rm(complete, { recursive: true, force: true });
    await rename(folder, complete);
    await move(results, complete, place);
  }
  const leftovers = (await list(place)).filter((name) => name.endsWith(UNFINISHED));
  await Promise.all(leftovers.map((name) => remove(join(place, name))));
  return true;
}

/** Moves these files, as far as they're there. Anything else could be from a step that's over. */
async function move(names: string[], from: string, to: string) {
  const there = await list(from);
  for (const name of names.filter((one) => there.includes(one))) {
    await rename(join(from, name), join(to, name));
  }
}

/** The names of what's in a folder. If it doesn't exist, that's nothing. */
const list = async (folder: string) => (await readdir(folder).catch(unless("ENOENT"))) ?? [];

/** Passes on every error but this one. */
const unless = (code: string) => (error: NodeJS.ErrnoException) => {
  if (error.code !== code) {
    throw error;
  }
};

const remove = (path: string) => rm(path, { recursive: true, force: true }).catch(() => {});
