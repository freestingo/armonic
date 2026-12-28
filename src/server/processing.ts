import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { RESULTS, type Step } from "~/songs/song";
import type { AudioFolder } from "./audio-folder";
import type { Database } from "./database";
import { songs } from "./schema";

/**
 * The language that the laptop and the app speak with each other. It gets a new number when one
 * of them couldn't understand an older version of the other any more.
 */
export const PROTOCOL = 2;
/** After this many milliseconds without a word from the laptop, it's asleep, off or offline. */
const SILENCE = 30_000;

/** The step, the file that it needs, and how long the song is, so that the laptop can plan. */
type Work = {
  song: string;
  stage: Step;
  recording: string;
  seconds: number;
  /** The files that it should hand in. */
  results: string[];
};
type Progress = { share: number; secondsLeft: number | undefined };
export type Laptop = {
  status: "never seen" | "away" | "here" | "too old" | "too new";
  /** What it's working on right now. */
  working?: Progress & { song: string };
};

/**
 * Hands out the work, one step of one song at a time. The database only knows which steps are
 * done. What the laptop is doing at the moment comes from its messages, so that it can be
 * forgotten when Armonic starts again: the next message brings it back.
 */
export class Processing {
  readonly #database: Database;
  readonly #folder: AudioFolder;
  #heardAt: number | undefined;
  #protocol = PROTOCOL;
  #working: (Progress & { song: string }) | undefined;

  constructor(database: Database, folder: AudioFolder) {
    this.#database = database;
    this.#folder = folder;
  }

  /**
   * The next step, for the song that has waited the longest. Songs whose folder can't be reached
   * wait until it's back.
   */
  async nextStep(protocol: number): Promise<Work | undefined> {
    this.#hear(protocol);
    this.#working = undefined;
    if (protocol !== PROTOCOL) {
      return undefined;
    }
    const waiting = await this.#database
      .select()
      .from(songs)
      .where(and(ne(songs.stage, "done"), isNull(songs.problem)))
      .orderBy(asc(songs.addedAt));
    const outOfReach = new Set<string>();
    for (const { id, kind, stage, format, seconds, folder } of waiting) {
      if (stage === "done" || outOfReach.has(folder)) {
        continue;
      }
      if (await this.#folder.isReachable(folder)) {
        const isIsolated = kind === "mix" && stage === "transcribe";
        const recording = isIsolated ? "piano.flac" : `original.${format}`;
        return { song: id, stage, recording, seconds, results: RESULTS[kind][stage] };
      }
      outOfReach.add(folder);
    }
    return undefined;
  }

  /** Notes how far the laptop is. Says no if nobody wants the song any more. */
  async report(song: string, progress: Progress): Promise<boolean> {
    this.#hear(PROTOCOL);
    const wanted = await this.#isWanted(song);
    this.#working = wanted ? { song, ...progress } : undefined;
    return wanted;
  }

  /** A step is over. What the laptop said about it doesn't count for the next one. */
  stepEnded() {
    this.#hear(PROTOCOL);
    this.#working = undefined;
  }

  laptop(): Laptop {
    if (this.#heardAt === undefined) {
      return { status: "never seen" };
    }
    if (this.#protocol !== PROTOCOL) {
      return { status: this.#protocol < PROTOCOL ? "too old" : "too new" };
    }
    return Date.now() - this.#heardAt > SILENCE
      ? { status: "away" }
      : { status: "here", working: this.#working };
  }

  #hear(protocol: number) {
    this.#heardAt = Date.now();
    this.#protocol = protocol;
  }

  async #isWanted(id: string): Promise<boolean> {
    const [song] = await this.#database
      .select({ stage: songs.stage })
      .from(songs)
      .where(and(eq(songs.id, id), ne(songs.stage, "done"), isNull(songs.problem)));
    return song !== undefined;
  }
}
