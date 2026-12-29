import type { Attacks } from "./attacks";
import type { Recorded } from "./recording";
import { PORTION, type Source, type Stretcher } from "./stretcher";

/** From this moment on, the song goes on from a place at a certain speed. */
type Turn = {
  /** On the audio clock, counted in samples. */
  from: number;
  /** In the song, in seconds. */
  place: number;
  /** 1 is as fast as the recording. */
  speed: number;
};
/** A part of the song that's played in one go. It ends when the next one begins. */
type Run = Turn & {
  /** Where the speed changes on the way. */
  turns: Turn[];
  /** When it has reached its full volume. */
  audible: number;
  /** When someone has stopped it. */
  stopped: number;
  /** Makes its sound, if it's faster or slower than the recording. */
  stretcher?: Stretcher;
};
/** Copies samples from the first one on. */
type Copy = (side: number, first: number, into: Float32Array) => void;

/** How long a sound takes to appear and to disappear, in seconds. Without that, it would click. */
const FADE = 0.005;
/** How many samples of the recording it takes to calculate one between them. */
const REACH = 48;
/** Sound at another speed takes a while to get going. This is when that begins, in seconds. */
const EARLY = 0.2;
/** How many portions of it are made at most while a single block is played. */
const MOST = 6;

/**
 * Plays a recording whose pieces arrive over time. It fills in exactly the samples that belong to
 * a moment on the audio clock, so that nothing can drift apart. The recording may have a different
 * number of samples per second than the clock.
 */
export class Tape {
  readonly #about: Recorded;
  readonly #attacks: Attacks;
  readonly #clockRate: number;
  readonly #pieces = new Map<number, Float32Array[]>();
  readonly #fade: number;
  /** One sample on the clock is `down` parts of a sample in the recording, which has `up` parts. */
  readonly #up: number;
  readonly #down: number;
  readonly #reach: number;
  /** How much each sample nearby counts, for every part of a sample. */
  readonly #weights: Float32Array;
  #stretchers: Stretcher[] = [];
  /** In the order in which they begin. */
  #runs: Run[] = [];
  /** When the next block begins, as far as the tape knows. */
  #time = 0;
  #nearby = new Float32Array();
  #sound = new Float32Array();

  constructor(about: Recorded, clockRate: number, attacks: Attacks) {
    const shared = commonDivisor(about.rate, clockRate);
    this.#about = about;
    this.#attacks = attacks;
    this.#clockRate = clockRate;
    this.#fade = Math.round(FADE * clockRate);
    this.#up = clockRate / shared;
    this.#down = about.rate / shared;
    this.#reach = this.#up === this.#down ? 2 : 2 * Math.ceil((REACH / 2) * this.#slower);
    this.#weights = weigh(this.#up, this.#reach, 1 / this.#slower);
  }

  /** If the clock has fewer samples per second, it can't play the highest tones. */
  get #slower() {
    return Math.max(1, this.#down / this.#up);
  }

  /** From now on, it can also play faster and slower. Two of them can follow each other. */
  use(stretchers: Stretcher[]) {
    this.#stretchers = stretchers;
  }

  /** Every side of a piece has as many samples as the others. */
  add(piece: number, sides: Float32Array[]) {
    this.#pieces.set(piece, sides);
  }

  forget(piece: number) {
    this.#pieces.delete(piece);
  }

  /**
   * From this moment on, it plays the recording from this place, which is in seconds. That's also
   * when everything before it ends. Whatever was planned for later doesn't happen any more.
   */
  play(from: number, place: number, speed = 1) {
    this.#runs = this.#runs.filter((run) => run.from < from);
    const turn = { from, place, speed };
    const last = this.#runs.at(-1);
    if (last && this.#goesOn(last, turn)) {
      last.turns = [...last.turns.filter((old) => old.from < from), turn];
    } else {
      this.#runs.push({ ...turn, turns: [turn], audible: from, stopped: Infinity });
    }
  }

  /** Whether the same sound simply goes on, although maybe at another speed. */
  #goesOn(run: Run, { from, place, speed }: Turn) {
    const isSameKind = (run.speed === 1) === (speed === 1);
    return isSameKind && run.stopped > from && Math.abs(this.#placeIn(run, from) - place) < 0.001;
  }

  /** Where in the song a run is at a moment. */
  #placeIn(run: Run, time: number) {
    const { from, place, speed } = run.turns.findLast((turn) => turn.from <= time) ?? run;
    return place + ((time - from) / this.#clockRate) * speed;
  }

  /** Whether there's still something to hear, or something planned. */
  get isBusy() {
    return this.#runs.length > 0;
  }

  /** Fades out, unless it has to be over at once. */
  stop(atOnce = false) {
    this.#runs = atOnce ? [] : this.#runs.filter(({ from }) => from - this.#fade < this.#time);
    for (const run of this.#runs) {
      run.stopped = Math.min(run.stopped, this.#time + this.#fade);
    }
  }

  /**
   * Writes the next block of sound. The time comes from the browser, but Chrome tells the time of
   * the block before if the page connects sounds at that moment. So the tape counts along.
   */
  fill(sides: Float32Array[], browserTime: number) {
    for (const side of sides) {
      side.fill(0);
    }
    const length = sides[0]?.length ?? 0;
    const time = Math.max(this.#time, browserTime);
    this.#time = time + length;
    const endOf = (run: Run, i: number) =>
      Math.min(run.stopped, this.#runs[i + 1]?.from ?? Infinity);
    if (this.#runs.some((run, i) => endOf(run, i) <= time)) {
      this.#runs = this.#runs.filter((run, i) => endOf(run, i) > time);
    }
    for (const [i, run] of this.#runs.entries()) {
      const isReady = run.speed === 1 || this.#prepare(run, time, length);
      // It has reached its full volume when it's due, so that the first note begins sharply.
      if (isReady && run.audible - this.#fade < time + length) {
        this.#fillWith(run, endOf(run, i), sides, time);
      }
    }
  }

  #fillWith(run: Run, end: number, sides: Float32Array[], time: number) {
    const { stretcher } = run;
    const begin = stretcher ? 0 : Math.round(run.place * this.#about.rate * this.#up);
    const position = begin + (time - run.from) * this.#down;
    const copy: Copy = stretcher ? (...what) => stretcher.copy(...what) : this.#copy;
    const [since, left] = [time - run.audible + this.#fade, end - time];
    for (const [i, side] of sides.entries()) {
      const sound = this.#read(copy, i, position, side.length);
      for (let k = 0; k < side.length; k++) {
        const volume = Math.min(1, Math.max(0, Math.min(since + k, left - k) / this.#fade));
        side[k] = (side[k] ?? 0) + volume * (sound[k] ?? 0);
      }
    }
  }

  /** Makes the sound that a run at another speed needs for this block. Says whether it's there. */
  #prepare(run: Run, time: number, length: number): boolean {
    /** Which of its samples are needed until a moment on the clock. */
    const until = (moment: number) =>
      Math.ceil(((moment - run.from) * this.#down) / this.#up) + this.#reach / 2 + 1;
    if (!run.stretcher) {
      const stretcher = this.#stretchers.find((one) =>
        this.#runs.every((r) => r.stretcher !== one),
      );
      if (!stretcher || time < run.from - EARLY * this.#clockRate) {
        return false;
      }
      // If there's too little time to get going, it's heard a little later, but at the right place.
      const blocks = Math.ceil(stretcher.warmUp / PORTION / MOST) + 2;
      run.audible = Math.max(run.from, time + blocks * length + this.#fade);
      const first = until(run.audible - this.#fade) - this.#reach - 2 - stretcher.warmUp;
      stretcher.restart(Math.floor(first / PORTION) * PORTION);
      run.stretcher = stretcher;
    }
    const { stretcher } = run;
    const begin = run.audible - this.#fade;
    const missing = (until(Math.max(begin, time + length)) - stretcher.next) / PORTION;
    // Until it's heard, the work is spread over all the blocks that are left.
    const blocks = Math.max(1, Math.floor((begin - time) / length));
    for (let i = 0; i < Math.min(MOST, Math.ceil(missing / blocks)); i++) {
      stretcher.make((sample) => this.#sourceOf(run, sample), this.#copy);
    }
    return stretcher.next >= until(time + length);
  }

  /** What of the recording belongs to a sample at another speed. */
  #sourceOf(run: Run, sample: number): Source {
    const { rate } = this.#about;
    const time = run.from + (sample * this.#up) / this.#down;
    if (time < run.from) {
      // It gets going at the recording's own speed. Then it begins in step with what was heard before.
      const begin = this.#attacks.inRecording(run.place, run.speed);
      return { sample: (begin + (time - run.from) / this.#clockRate) * rate, pace: 1 };
    }
    const { speed } = run.turns.findLast((turn) => turn.from <= time) ?? run;
    const place = this.#placeIn(run, time);
    return {
      sample: this.#attacks.inRecording(place, speed) * rate,
      pace: this.#attacks.paceAt(place, speed),
    };
  }

  /** Reads samples for the clock, from a position in parts of a sample. */
  #read(copy: Copy, side: number, position: number, length: number): Float32Array {
    const [up, down, reach, weights] = [this.#up, this.#down, this.#reach, this.#weights];
    const sample = Math.floor(position / up);
    const size = Math.ceil((length * down) / up) + reach + 1;
    if (this.#nearby.length !== size) {
      this.#nearby = new Float32Array(size);
    }
    const nearby = this.#nearby;
    copy(side, sample - reach / 2 + 1, nearby);
    if (this.#sound.length !== length) {
      this.#sound = new Float32Array(length);
    }
    let [at, part] = [0, position - sample * up];
    for (let i = 0; i < length; i++) {
      const row = part * reach;
      let sum = 0;
      for (let k = 0; k < reach; k++) {
        sum += (nearby[at + k] ?? 0) * (weights[row + k] ?? 0);
      }
      this.#sound[i] = sum;
      part += down;
      while (part >= up) {
        part -= up;
        at++;
      }
    }
    return this.#sound;
  }

  /** Copies samples of the recording, also from several pieces. What isn't there is silent. */
  readonly #copy: Copy = (side, first, into) => {
    into.fill(0);
    const { perPiece } = this.#about;
    for (let i = Math.max(0, -first); i < into.length; ) {
      const piece = Math.floor((first + i) / perPiece);
      const start = first + i - piece * perPiece;
      const sound = this.#pieces.get(piece)?.[side]?.subarray(start, start + into.length - i);
      if (sound) {
        into.set(sound, i);
      }
      i += perPiece - start;
    }
  };
}

/**
 * How much each neighbour counts for a sound in between: the usual curve for that, which fades out
 * towards the most distant ones. A part of 0 is a sample itself, so only that one counts.
 */
function weigh(parts: number, reach: number, highest: number): Float32Array {
  const weights = new Float32Array(parts * reach);
  for (let part = 0; part < parts; part++) {
    const row = Array.from({ length: reach }, (_, k) => {
      const distance = k - reach / 2 + 1 - part / parts;
      const angle = Math.PI * distance * highest;
      const wave = angle === 0 ? 1 : Math.sin(angle) / angle;
      return Math.abs(distance) >= reach / 2 ? 0 : wave * window(distance / (reach / 2));
    });
    const sum = row.reduce((all, weight) => all + weight, 0);
    weights.set(
      row.map((weight) => weight / sum),
      part * reach,
    );
  }
  return weights;
}

/** Kaiser's window, from 1 in the middle to almost nothing at -1 and 1. */
function window(at: number) {
  const bessel = (x: number) => {
    let [sum, term] = [1, 1];
    for (let k = 1; k < 40; k++) {
      term *= (x / (2 * k)) ** 2;
      sum += term;
    }
    return sum;
  };
  const steepness = 9;
  return bessel(steepness * Math.sqrt(Math.max(0, 1 - at * at))) / bessel(steepness);
}

function commonDivisor(a: number, b: number): number {
  return b === 0 ? a : commonDivisor(b, a % b);
}
