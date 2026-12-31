import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { RESULTS, type Step } from "~/songs/song";
import type { AudioFolder } from "./audio-folder";
import type { Database } from "./database";
import { songs } from "./schema";

/**
 * The language that the laptops and the app speak with each other. It gets a new number when one
 * of them couldn't understand an older version of the other any more.
 */
export const PROTOCOL = 2;
/** After this many milliseconds without a word from a laptop, it's asleep, off or offline. */
const SILENCE = 30_000;
/** After a week, nobody waits for it any more. It may also have got another name. */
const GONE = 7 * 24 * 60 * 60 * 1000;

/** The laptop that asks or tells something. */
export type Sender = {
  /** What its owner has called it, or nothing. */
  name: string;
  /** With a graphics card, it's several times as fast. */
  hasCard: boolean;
};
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
type Working = Progress & { song: string; stage: Step };

/** A laptop as the pages see it. */
export type Laptop = {
  name: string;
  /** Only one that's here can work. It's busy while another program needs its graphics card. */
  status: "here" | "busy" | "away" | "too old" | "too new";
  /** What it's working on right now. */
  working?: Working;
};

/** What Armonic remembers about a laptop. */
type Known = {
  hasCard: boolean;
  heardAt: number;
  protocol: number;
  isBusy: boolean;
  working?: Working & { doneAt: number };
  /** The song that it should stop working on. It hears that with its next report. */
  stopped?: string;
  /** The song of which it has just finished a step. */
  begun?: string;
};

/**
 * Hands out the work, one step of one song at a time. The database only knows which steps are
 * done. What the laptops are doing at the moment comes from their messages, so that it can be
 * forgotten when Armonic starts again: the next messages bring it back.
 */
export class Processing {
  readonly #database: Database;
  readonly #folder: AudioFolder;
  /** By their names. All laptops without one count as the same. */
  readonly #laptops = new Map<string, Known>();

  constructor(database: Database, folder: AudioFolder) {
    this.#database = database;
    this.#folder = folder;
  }

  /**
   * The next step for a laptop, of the song that has waited the longest. While a faster laptop is
   * here, it can only finish the song that it has begun. Songs whose folder can't be reached wait
   * until it's back.
   */
  async nextStep(sender: Sender, protocol: number, isBusy = false): Promise<Work | undefined> {
    const laptop = this.#hear(sender);
    const { begun } = laptop;
    Object.assign(laptop, { protocol, isBusy });
    laptop.working = laptop.stopped = laptop.begun = undefined;
    if (statusOf(laptop) !== "here") {
      return undefined;
    }
    const waiting = await this.#database
      .select()
      .from(songs)
      .where(and(ne(songs.stage, "done"), isNull(songs.problem)))
      .orderBy(asc(songs.addedAt));
    const choice = this.#isSpared(laptop) ? waiting.filter(({ id }) => id === begun) : waiting;
    const outOfReach = new Set<string>();
    for (const { id, kind, stage, format, seconds, folder } of choice) {
      if (stage === "done" || outOfReach.has(folder)) {
        continue;
      }
      if (!(await this.#folder.isReachable(folder))) {
        outOfReach.add(folder);
        continue;
      }
      // Nothing may wait between these two, or another laptop could get the same step.
      if (!this.#rival(laptop, id, stage)) {
        const nothingYet = { share: 0, secondsLeft: undefined, doneAt: Number.POSITIVE_INFINITY };
        laptop.working = { song: id, stage, ...nothingYet };
        const isIsolated = kind === "mix" && stage === "transcribe";
        const recording = isIsolated ? "piano.flac" : `original.${format}`;
        return { song: id, stage, recording, seconds, results: RESULTS[kind][stage] };
      }
    }
    return undefined;
  }

  /**
   * Notes how far a laptop is. Says no if it should stop, because nobody wants the song any more,
   * or because another laptop has finished this step, or will be done earlier. That can happen if
   * one of them was away, and also if Armonic has just started and knows nothing yet.
   */
  async report(sender: Sender, song: string, progress: Progress): Promise<boolean> {
    const laptop = this.#hear(sender);
    const stage = await this.#stageOf(song);
    const { working, stopped } = laptop;
    const isOver = stopped === song || (working?.song === song && working.stage !== stage);
    const { secondsLeft = Number.POSITIVE_INFINITY } = progress;
    const doneAt = Date.now() + secondsLeft * 1000;
    const rival = stage && this.#rival(laptop, song, stage);
    if (!stage || isOver || (rival?.working && rival.working.doneAt <= doneAt)) {
      stop(laptop, song);
      return false;
    }
    if (rival) {
      stop(rival, song);
    }
    laptop.working = { song, stage, ...progress, doneAt };
    return true;
  }

  /** A laptop's step is over. If the song has another one, it may go on with that. */
  stepEnded(sender: Sender, song: string) {
    const laptop = this.#hear(sender);
    laptop.working = undefined;
    laptop.begun = song;
  }

  /** All that have been in touch since Armonic started, and within the last week. */
  laptops(): Laptop[] {
    const known = [...this.#laptops].filter(([, { heardAt }]) => Date.now() - heardAt < GONE);
    return known.map(([name, laptop]) => {
      const status = statusOf(laptop);
      if (status !== "here" || !laptop.working) {
        return { name, status };
      }
      const { doneAt, ...working } = laptop.working;
      return { name, status, working };
    });
  }

  #hear({ name, hasCard }: Sender): Known {
    const known = this.#laptops.get(name) ?? { protocol: PROTOCOL, isBusy: false };
    const laptop = Object.assign(known, { hasCard, heardAt: Date.now() });
    this.#laptops.set(name, laptop);
    return laptop;
  }

  /** Whether another laptop could work that is much faster than this one. */
  #isSpared(laptop: Known): boolean {
    const isFaster = (other: Known) => other.hasCard && !laptop.hasCard;
    return [...this.#laptops.values()].some(
      (other) => isFaster(other) && statusOf(other) === "here",
    );
  }

  /** Another laptop that's here and works on the same step. */
  #rival(laptop: Known, song: string, stage: Step): Known | undefined {
    return [...this.#laptops.values()].find(
      (other) =>
        other !== laptop &&
        statusOf(other) === "here" &&
        other.working?.song === song &&
        other.working.stage === stage,
    );
  }

  /** What has to happen next with a song, if anyone still wants that. */
  async #stageOf(id: string): Promise<Step | undefined> {
    const [song] = await this.#database
      .select({ stage: songs.stage })
      .from(songs)
      .where(and(eq(songs.id, id), isNull(songs.problem)));
    return song && song.stage !== "done" ? song.stage : undefined;
  }
}

function statusOf({ heardAt, protocol, isBusy }: Known): Laptop["status"] {
  if (protocol !== PROTOCOL) {
    return protocol < PROTOCOL ? "too old" : "too new";
  }
  if (Date.now() - heardAt > SILENCE) {
    return "away";
  }
  return isBusy ? "busy" : "here";
}

function stop(laptop: Known, song: string) {
  laptop.working = undefined;
  laptop.stopped = song;
}
