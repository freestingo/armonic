import type { Recorded } from "./recording";

/** A stretch of the recording that's played at a certain time. Both are counted in samples. */
type Stretch = {
  /** When it begins and ends, on the audio clock. */
  from: number;
  until: number;
  /** Where in the recording it begins, in parts of a sample. */
  place: number;
};

/** How long a sound takes to appear and to disappear, in seconds. Without that, it would click. */
const FADE = 0.005;
/** How many samples of the recording it takes to calculate one between them. */
const REACH = 48;

/**
 * Plays a recording whose pieces arrive over time. It fills in exactly the samples that belong to
 * a moment on the audio clock, so that nothing can drift apart. The recording may have a different
 * number of samples per second than the clock.
 */
export class Tape {
  readonly #about: Recorded;
  readonly #pieces = new Map<number, Float32Array[]>();
  readonly #fade: number;
  /** One sample on the clock is `down` parts of a sample in the recording, which has `up` parts. */
  readonly #up: number;
  readonly #down: number;
  readonly #reach: number;
  /** How much each sample nearby counts, for every part of a sample. */
  readonly #weights: Float32Array;
  #stretches: Stretch[] = [];
  /** When the next block begins, as far as the tape knows. */
  #time = 0;
  #nearby = new Float32Array();
  #sound = new Float32Array();

  constructor(about: Recorded, clockRate: number) {
    const shared = commonDivisor(about.rate, clockRate);
    this.#about = about;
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

  /** Every side of a piece has as many samples as the others. */
  add(piece: number, sides: Float32Array[]) {
    this.#pieces.set(piece, sides);
  }

  forget(piece: number) {
    this.#pieces.delete(piece);
  }

  /** From this moment on, it plays the recording from this place, which is in seconds. */
  play(from: number, place: number) {
    const parts = Math.round(place * this.#about.rate * this.#up);
    this.#stretches.push({ from, until: Number.POSITIVE_INFINITY, place: parts });
  }

  stop() {
    for (const stretch of this.#stretches) {
      stretch.until = Math.min(stretch.until, this.#time);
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
    if (this.#stretches.some(({ until }) => until + this.#fade <= time)) {
      this.#stretches = this.#stretches.filter(({ until }) => until + this.#fade > time);
    }
    for (const stretch of this.#stretches) {
      // It has reached its full volume when it's due, so that the first note begins sharply.
      if (stretch.from - this.#fade < time + length) {
        this.#fillWith(stretch, sides, time);
      }
    }
  }

  #fillWith({ from, until, place }: Stretch, sides: Float32Array[], time: number) {
    const position = place + (time - from) * this.#down;
    const [since, left] = [time - from + this.#fade, until + this.#fade - time];
    for (const [i, side] of sides.entries()) {
      const sound = this.#read(i, position, side.length);
      for (let k = 0; k < side.length; k++) {
        const volume = Math.min(1, Math.max(0, Math.min(since + k, left - k) / this.#fade));
        side[k] = (side[k] ?? 0) + volume * (sound[k] ?? 0);
      }
    }
  }

  /** Reads samples for the clock, from a position in parts of a sample. */
  #read(side: number, position: number, length: number): Float32Array {
    const [up, down, reach, weights] = [this.#up, this.#down, this.#reach, this.#weights];
    const sample = Math.floor(position / up);
    const first = sample - reach / 2 + 1;
    const nearby = this.#collect(side, first, Math.ceil((length * down) / up) + reach + 1);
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

  /** Puts neighbours together, also from two pieces. What isn't there is silent. */
  #collect(side: number, first: number, length: number): Float32Array {
    if (this.#nearby.length < length) {
      this.#nearby = new Float32Array(length);
    }
    this.#nearby.fill(0);
    const { perPiece } = this.#about;
    for (let i = Math.max(0, -first); i < length; ) {
      const piece = Math.floor((first + i) / perPiece);
      const start = first + i - piece * perPiece;
      const sound = this.#pieces.get(piece)?.[side]?.subarray(start, start + length - i);
      if (sound) {
        this.#nearby.set(sound, i);
      }
      i += perPiece - start;
    }
    return this.#nearby;
  }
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
