/** How long it takes to get softer before a loud moment, in seconds. All sound waits for that. */
const AHEAD = 0.005;
/** How quickly the volume comes back after it. */
const RECOVERY = 0.15;
/** Sound above 1 would distort. If something has to get softer anyway, it ends up below that. */
const HIGHEST = 0.99;

/**
 * Keeps several sounds together from distorting. It turns the volume down just before they get too
 * loud, and up again afterwards. Everything else stays exactly as it is, down to the last number.
 * The browser's own compressor lets loud moments through, and also changes softer sounds.
 */
export class Limiter {
  readonly #ahead: number;
  readonly #recovery: number;
  /** What came in most recently. It goes round in circles, like all of these. */
  readonly #waiting: Float32Array[];
  readonly #volumes: Float64Array;
  /** The volumes that recent sounds need, without the ones that a later, lower one has replaced. */
  readonly #needs: { at: number; volume: number }[] = [];
  #sum: number;
  #volume = 1;
  #time = 0;

  constructor(rate: number, sides: number) {
    this.#ahead = Math.round(AHEAD * rate);
    this.#recovery = 1 - Math.exp(-1 / (RECOVERY * rate));
    this.#waiting = Array.from({ length: sides }, () => new Float32Array(this.#ahead));
    this.#volumes = new Float64Array(this.#ahead).fill(1);
    this.#sum = this.#ahead;
  }

  /** Drops the sound that's still waiting to come out. */
  forget() {
    for (const side of this.#waiting) {
      side.fill(0);
    }
  }

  /**
   * The output is what came in a moment earlier. A side that isn't there is silent. This runs for
   * every single sample, so it doesn't create anything that has to be cleaned up.
   */
  process(input: Float32Array[], output: Float32Array[]) {
    const [waiting, ahead] = [this.#waiting, this.#ahead];
    const length = output[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      let loudest = 0;
      for (let s = 0; s < input.length; s++) {
        loudest = Math.max(loudest, Math.abs(input[s]?.[i] ?? 0));
      }
      const slot = this.#time % ahead;
      const volume = this.#follow(loudest, slot);
      for (let s = 0; s < waiting.length; s++) {
        const [side, recent] = [output[s], waiting[s]];
        if (side && recent) {
          side[i] = (recent[slot] ?? 0) * volume;
          recent[slot] = input[s]?.[i] ?? 0;
        }
      }
      this.#time++;
    }
  }

  /**
   * The volume for what comes out now, which already knows what comes in. It's the average of the
   * latest volumes, so it reaches the lowest one just in time for the sound that needs it.
   */
  #follow(loudest: number, slot: number): number {
    const volume = this.#sum / this.#ahead;
    const needs = this.#needs;
    if (loudest > 1) {
      const need = HIGHEST / loudest;
      while ((needs.at(-1)?.volume ?? 0) >= need) {
        needs.pop();
      }
      needs.push({ at: this.#time, volume: need });
    }
    if (needs[0] && needs[0].at <= this.#time - this.#ahead) {
      needs.shift();
    }
    const target = needs[0]?.volume ?? 1;
    const recovered = this.#volume + (target - this.#volume) * this.#recovery;
    this.#volume = target - recovered < 1e-6 ? target : recovered;
    this.#sum += this.#volume - (this.#volumes[slot] ?? 1);
    this.#volumes[slot] = this.#volume;
    return volume;
  }
}
