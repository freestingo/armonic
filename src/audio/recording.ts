import type { TapeMessage, TapeOptions } from "./processors";

/** What there is to know about a recording before its pieces arrive. */
export type Recorded = {
  /** Samples per second, for each side. */
  rate: number;
  /** How many samples each side has. */
  samples: number;
  /** How many of them are in a piece. The last one has fewer. */
  perPiece: number;
};
/** A part of the recording, such as the backing track. */
export type Track = {
  /** Where its pieces are. A slash and the number of the piece follow. */
  address: string;
  output: AudioNode;
};
/** A part of the song that repeats, in seconds. */
export type Passage = { start: number; end: number };
/** Why a piece doesn't arrive: nobody answers, the server can't reach it, or it doesn't exist. */
export type Trouble = "connection" | "folder" | "file";

/** How much sound is ready, in seconds. */
export type Supply = {
  /** After the place that's played. */
  ahead: number;
  /** Before that, for a jump back. */
  behind: number;
  /** From the beginning of a passage on, so that it can begin again at any time. */
  beginning: number;
};
const PLENTY: Supply = { ahead: 30, behind: 10, beginning: 30 };
/** After a failure, it tries again after this many milliseconds. */
const PAUSE = 1000;
/** A piece that takes longer than this many milliseconds is too slow to be played anyway. */
const PATIENCE = 15_000;

/**
 * What's enough on a phone, which closes pages that need a lot of memory. If a recording has more
 * samples per second than usual, the same memory is full after fewer seconds.
 */
export function sparingSupply({ rate }: Recorded): Supply {
  const share = Math.min(1, 48_000 / rate);
  return { ahead: 30 * share, behind: 5 * share, beginning: Math.max(5, 10 * share) };
}

/**
 * The sound of a song, which arrives in pieces. A whole song would take too long to load, and too
 * much memory. All tracks run on the same tape, so they can't drift apart.
 */
export class Recording {
  readonly #context: AudioContext;
  readonly #about: Recorded;
  readonly #tracks: Track[];
  readonly #starts: number[];
  readonly #supply: Supply;
  readonly #opener: BaseAudioContext;
  readonly #loaded = new Set<number>();
  readonly #listeners = new Set<() => void>();
  #tape: AudioWorkletNode | undefined;
  #place = 0;
  #passage: Passage | undefined;
  #trouble: Trouble | undefined;
  /** Ends everything that's still being loaded. */
  #closing = new AbortController();
  /** Pieces are being loaded, until this says that nobody needs them any more. */
  #loading: AbortSignal | undefined;

  /** `starts` says when the notes in it begin, so that they stay sharp at any speed. */
  constructor(
    context: AudioContext,
    about: Recorded,
    tracks: Track[],
    starts: number[] = [],
    supply = PLENTY,
  ) {
    this.#context = context;
    this.#about = about;
    this.#tracks = tracks;
    this.#starts = starts;
    this.#supply = supply;
    // At the recording's own rate, the browser doesn't change a single number.
    this.#opener = new OfflineAudioContext(2, 1, about.rate);
  }

  /** Gets the tape ready, and begins to load the sound. */
  open() {
    this.#closing = new AbortController();
    const processorOptions: TapeOptions = {
      about: this.#about,
      sides: this.#tracks.length * 2,
      starts: this.#starts,
    };
    this.#tape = new AudioWorkletNode(this.#context, "tape", {
      numberOfInputs: 0,
      numberOfOutputs: this.#tracks.length,
      outputChannelCount: this.#tracks.map(() => 2),
      processorOptions,
    });
    for (const [i, { output }] of this.#tracks.entries()) {
      this.#tape.connect(output, i);
    }
    this.follow(this.#place, this.#passage);
  }

  close() {
    this.#closing.abort();
    // It ends by itself, as soon as its sound has faded out.
    this.#tell({ close: true });
    this.#tape = undefined;
    this.#loaded.clear();
  }

  /**
   * From a moment on the audio clock on, it plays the song from this place, in seconds. What it
   * played before goes on until then, and there's no gap. A speed of 1 is that of the recording.
   */
  play(from: number, place: number, speed: number) {
    this.#tell({ play: { from, place, speed } });
  }

  stop() {
    // If the clock stands still, for example during a call, a fade would only be heard afterwards.
    this.#tell({ stop: true, atOnce: this.#context.state !== "running" });
  }

  /**
   * Loads what comes after this place, and forgets what's far away from it, but not the beginning
   * of the passage. If that has no end yet, it's infinite.
   */
  follow(place: number, passage?: Passage) {
    this.#place = place;
    this.#passage = passage;
    const { signal } = this.#closing;
    if (this.#tape && this.#loading !== signal) {
      this.#loading = signal;
      void this.#load(signal).finally(() => {
        this.#loading = this.#loading === signal ? undefined : this.#loading;
      });
    }
  }

  /** Until where there's sound without a gap, from this place on. */
  readyUntil(place: number): number {
    const { rate, samples, perPiece } = this.#about;
    let piece = this.#pieceAt(place);
    while (this.#loaded.has(piece)) {
      piece++;
    }
    const end = piece * perPiece;
    return end >= samples ? Number.POSITIVE_INFINITY : Math.max(place, end / rate);
  }

  /** Why nothing arrives at the moment, or nothing if it does. */
  readonly trouble = () => this.#trouble;

  /** Tells the listener when a piece has arrived, or didn't. */
  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  #pieceAt(place: number) {
    return Math.max(0, Math.floor((place * this.#about.rate) / this.#about.perPiece));
  }

  #tell(message: TapeMessage, moved: Transferable[] = []) {
    this.#tape?.port.postMessage(message, moved);
  }

  /** Loads one piece after the other, always the one that's needed first. */
  async #load(closing: AbortSignal) {
    for (;;) {
      const piece = this.#next();
      if (piece === undefined) {
        return;
      }
      let trouble: Trouble | undefined;
      try {
        const sides = await Promise.all(
          this.#tracks.map(({ address }) => this.#fetch(`${address}/${piece}`, closing)),
        );
        closing.throwIfAborted();
        this.#add(piece, sides.flat());
      } catch (error) {
        if (closing.aborted) {
          return;
        }
        trouble = error instanceof Failure ? error.trouble : "connection";
      }
      this.#trouble = trouble;
      for (const listener of this.#listeners) {
        listener();
      }
      if (trouble) {
        await new Promise((over) => setTimeout(over, PAUSE));
      }
    }
  }

  #add(piece: number, sides: Float32Array<ArrayBuffer>[]) {
    this.#loaded.add(piece);
    const moved = sides.map(({ buffer }) => buffer);
    this.#tell({ add: piece, sides }, moved);
  }

  /** Which piece to load now, if any. On the way, it forgets the ones that are far away. */
  #next(): number | undefined {
    if (!this.#tape) {
      return undefined;
    }
    const wanted = this.#wanted();
    const first = this.#pieceAt(this.#place - this.#supply.behind);
    const now = this.#pieceAt(this.#place);
    for (const piece of this.#loaded) {
      if (!wanted.has(piece) && (piece < first || piece > now)) {
        this.#loaded.delete(piece);
        this.#tell({ forget: piece });
      }
    }
    return [...wanted].find((piece) => !this.#loaded.has(piece));
  }

  /** The pieces that are played next, in this order. */
  #wanted(): Set<number> {
    const [place, passage] = [this.#place, this.#passage];
    const { ahead, beginning } = this.#supply;
    const all = this.#pieces(place, place + ahead);
    if (!passage) {
      return new Set(all);
    }
    const { start, end } = passage;
    const [now, again] = [Math.min(place + ahead, end), Math.min(start + beginning, end)];
    // What follows after the passage comes last, for the moment when it doesn't repeat any more.
    // If the song is already behind it, it may still go back to its beginning at any time.
    const next = place < end ? this.#pieces(place, now) : all;
    return new Set([...next, ...this.#pieces(start, again), ...all]);
  }

  /** Every piece with sound from between two places. */
  #pieces(from: number, to: number): number[] {
    const { samples, perPiece } = this.#about;
    const first = this.#pieceAt(from);
    const last = Math.min(this.#pieceAt(to), Math.ceil(samples / perPiece) - 1);
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
  }

  /** Both sides of a piece. */
  async #fetch(address: string, closing: AbortSignal): Promise<Float32Array<ArrayBuffer>[]> {
    const signal = AbortSignal.any([closing, AbortSignal.timeout(PATIENCE)]);
    const answer = await fetch(address, { signal });
    if (!answer.ok) {
      throw new Failure(troubleWith(answer.status));
    }
    const piece = await answer.arrayBuffer();
    const sound = await this.#opener.decodeAudioData(piece).catch(() => {
      throw new Failure("file");
    });
    // A recording with one side sounds the same on both.
    return [0, sound.numberOfChannels - 1].map((side) => sound.getChannelData(side).slice());
  }
}

/** There was an answer, but it's of no use. */
class Failure extends Error {
  readonly trouble: Trouble;
  constructor(trouble: Trouble) {
    super(`The piece didn't arrive because of the ${trouble}`);
    this.trouble = trouble;
  }
}

function troubleWith(status: number): Trouble {
  // While Armonic itself is gone, others answer in its place.
  const isGone = status === 502 || status === 504;
  return status === 503 ? "folder" : isGone ? "connection" : "file";
}
