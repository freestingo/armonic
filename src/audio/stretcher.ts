/** The core of the library that changes the speed without changing the pitch. */
export type Core = {
  readonly HEAP8: Int8Array;
  _main(): void;
  _configure(sides: number, block: number, interval: number, spread: boolean): void;
  _reset(): void;
  _inputLatency(): number;
  _outputLatency(): number;
  /** Returns where the sound goes in. Where it comes out follows right after that. */
  _setBuffers(sides: number, length: number): number;
  _seek(samples: number, speed: number): void;
  _process(input: number, output: number): void;
};

/** It works with overlapping blocks of sound. This is their length and their distance, in seconds. */
const [BLOCK, INTERVAL] = [0.12, 0.03];
/**
 * Below half the speed, the library shuffles its waves on purpose. Then steady tones waver, and a
 * shadow of every attack can be heard before it. So it never hears about a lower speed than this.
 */
const LOWEST = 0.5;
/** How many samples it makes at once. */
export const PORTION = 128;
/** How many of the latest samples it keeps. */
const KEPT = 4096;

/** Which sample of the recording to use, and how fast the recording runs around it. */
export type Source = { sample: number; pace: number };

/** Makes sound at another speed, as if it were a recording of its own that nobody has heard yet. */
export class Stretcher {
  readonly #core: Core;
  #before = 0;
  #after = 0;
  #memory = 0;
  #inputs: Float32Array[] = [];
  #outputs: Float32Array[] = [];
  #recent: Float32Array[] = [];
  /** The first sample that isn't made yet. */
  #next = 0;

  constructor(core: Core) {
    this.#core = core;
    core._main();
  }

  /**
   * Gets ready for recordings with this many sides and samples per second. All sides are treated
   * alike, so that the backing track and the piano still add up to the original.
   */
  configure(sides: number, rate: number) {
    const core = this.#core;
    // The library may spread its work evenly. Otherwise, some blocks would take too long.
    core._configure(sides, Math.round(BLOCK * rate), Math.round(INTERVAL * rate), true);
    [this.#before, this.#after] = [core._inputLatency(), core._outputLatency()];
    this.#memory = core._setBuffers(sides, this.#size);
    this.#recent = Array.from({ length: sides }, () => new Float32Array(KEPT));
    this.#connect();
  }

  get #size() {
    return this.#before + this.#after;
  }

  /** The library may get more memory, and then everything is somewhere else. */
  #connect() {
    const { buffer } = this.#core.HEAP8;
    const at = (i: number) =>
      new Float32Array(buffer, this.#memory + i * this.#size * 4, this.#size);
    this.#inputs = this.#recent.map((_, side) => at(side));
    this.#outputs = this.#recent.map((_, side) => at(this.#recent.length + side));
  }

  /** How many samples it has to make before the first good one. */
  get warmUp() {
    return this.#size;
  }

  get next() {
    return this.#next;
  }

  /** Forgets everything. The next sample that it makes gets this number. */
  restart(next: number) {
    this.#core._reset();
    this.#next = next;
    for (const side of this.#recent) {
      side.fill(0);
    }
  }

  /**
   * Makes the next samples. `sourceOf` says what belongs to one of them, and `copy` gets a part of
   * the recording.
   */
  make(
    sourceOf: (sample: number) => Source,
    copy: (side: number, first: number, into: Float32Array) => void,
  ) {
    const core = this.#core;
    if (this.#inputs[0]?.buffer !== core.HEAP8.buffer) {
      this.#connect();
    }
    const { sample, pace } = sourceOf(this.#next + this.#after);
    // It needs everything around this sample. Handing in all of it each time allows any jump.
    const first = Math.round(sample) - this.#after;
    for (const [side, input] of this.#inputs.entries()) {
      copy(side, first, input);
    }
    core._seek(this.#size, Math.max(pace, LOWEST));
    core._process(0, PORTION);
    const at = this.#next % KEPT;
    for (const [side, recent] of this.#recent.entries()) {
      recent.set(this.#outputs[side]?.subarray(0, PORTION) ?? [], (at + KEPT) % KEPT);
    }
    this.#next += PORTION;
  }

  /** Copies some of the latest samples. */
  copy(side: number, first: number, into: Float32Array) {
    const recent = this.#recent[side];
    for (let i = 0; i < into.length; i++) {
      into[i] = recent?.[(((first + i) % KEPT) + KEPT) % KEPT] ?? 0;
    }
  }
}
