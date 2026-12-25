import { access, mkdir, statfs, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { eq } from "drizzle-orm";
import type { Problem } from "~/songs/audio-file";
import type { Database } from "./database";
import { settings } from "./schema";

const SETTING = "audio-folder";
/**
 * If a network drive isn't there, an empty folder on the server's own disk is often left in its
 * place. This file tells the two apart.
 */
const MARKER = "armonic-folder.txt";
const MARKER_TEXT =
  "Armonic keeps its audio files in this folder. Please leave this file here: without it, Armonic thinks that the drive is missing.\n";

export type FolderState =
  /** The installation doesn't say yet where audio files may go. */
  | { status: "not allowed" }
  | { status: "not chosen"; root: string }
  | { status: "ready" | "unreachable"; root: string; path: string };

/** The folder in which new songs are kept. It's chosen in the app, inside the root. */
export class AudioFolder {
  readonly #database: Database;
  readonly #root: string | undefined;
  readonly #patience: number;
  readonly #checks = new Map<string, Promise<boolean>>();

  /** `root` is the part of the server that Armonic may use. It comes from the installation. */
  constructor(database: Database, root: string | undefined, { patience = 3000 } = {}) {
    this.#database = database;
    this.#root = root ? resolve(root) : undefined;
    this.#patience = patience;
  }

  async state(): Promise<FolderState> {
    const root = this.#root;
    if (!root) {
      return { status: "not allowed" };
    }
    const [chosen] = await this.#database.select().from(settings).where(eq(settings.name, SETTING));
    if (!chosen) {
      return { status: "not chosen", root };
    }
    const reachable = await this.isReachable(chosen.value);
    return { status: reachable ? "ready" : "unreachable", root, path: chosen.value };
  }

  /**
   * Whether a folder that was chosen once is really there. A drive that has lost its connection
   * can keep a program waiting for minutes, so this gives up earlier. Until the drive answers,
   * everyone waits for the same check, because Node can only wait for a few files at a time.
   */
  isReachable(folder: string): Promise<boolean> {
    let check = this.#checks.get(folder);
    if (!check) {
      check = access(join(folder, MARKER))
        .then(
          () => true,
          () => false,
        )
        .finally(() => this.#checks.delete(folder));
      this.#checks.set(folder, check);
    }
    return within(this.#patience, check, false);
  }

  /** Uses a folder from now on, and creates it if it doesn't exist. The path starts at the root. */
  async choose(path: string): Promise<{ path: string } | Problem> {
    const root = this.#root;
    if (!root) {
      return { problem: "The installation doesn't say yet where Armonic may keep audio files." };
    }
    const folder = resolve(root, path.trim());
    const fromRoot = relative(root, folder);
    if (fromRoot.split(sep)[0] === ".." || isAbsolute(fromRoot)) {
      return { problem: `Armonic may only use folders inside ${root}.` };
    }
    try {
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, MARKER), MARKER_TEXT);
    } catch (error) {
      return { problem: `Armonic can't use ${folder}. ${reason(error)}` };
    }
    await this.#database
      .insert(settings)
      .values({ name: SETTING, value: folder })
      .onConflictDoUpdate({ target: settings.name, set: { value: folder } });
    return { path: folder };
  }
}

/** How much more fits on the drive with this folder, in bytes. */
export async function freeSpace(folder: string): Promise<number | undefined> {
  const drive = await within(
    3000,
    statfs(folder).catch(() => undefined),
    undefined,
  );
  return drive && drive.bavail * drive.bsize;
}

/** Why a file or folder couldn't be written, for people. */
export function reason(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  switch (code) {
    case "EACCES":
    case "EPERM":
      return "It isn't allowed to write there. On the server, the folder has to belong to the user with the number 1000.";
    case "ENOSPC":
    case "EDQUOT":
      return "The drive is full.";
    case "EROFS":
      return "The drive can only be read.";
    case "ENOTDIR":
    case "EEXIST":
      return "There's a file with the same name as one of the folders.";
    default:
      return `The server says: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function within<T, U>(milliseconds: number, result: Promise<T>, otherwise: U): Promise<T | U> {
  let timer: NodeJS.Timeout;
  const patience = new Promise<U>((giveUp) => {
    timer = setTimeout(giveUp, milliseconds, otherwise);
  });
  return Promise.race([result, patience]).finally(() => clearTimeout(timer));
}
