/** Around the beginning of a note, the recording keeps its natural speed for this many seconds. */
const [BEFORE, AFTER] = [0.02, 0.03];
/** Notes that begin within this many seconds sound like one. */
const TOGETHER = 0.025;

/**
 * Changing the speed of a recording blurs the beginnings of its notes, which then come late. The
 * MIDI file says when they are. So these moments keep their natural speed, and what's between
 * them gets even slower instead. All places are in seconds from the beginning of the song.
 */
export class Attacks {
  readonly #starts: number[] = [];
  readonly #seconds: number;

  constructor(starts: number[], seconds: number) {
    this.#seconds = seconds;
    for (const start of starts.toSorted((a, b) => a - b)) {
      if (start - (this.#starts.at(-1) ?? Number.NEGATIVE_INFINITY) > TOGETHER) {
        this.#starts.push(start);
      }
    }
  }

  /** Where the recording has to be when the song is at this place. At a beginning, both agree. */
  inRecording(place: number, speed: number): number {
    if (speed >= 1 || place <= 0 || place >= this.#seconds) {
      return place;
    }
    const next = this.#after(place);
    const [last, following] = [this.#starts[next - 1], this.#starts[next]];
    const gap = (following ?? this.#seconds) - (last ?? 0);
    // Notes that follow quickly get less of it, so that there's always something left between them.
    const room = Math.min(1, gap / (2 * (BEFORE + AFTER)));
    let [from, begin] = [0, 0];
    if (last !== undefined) {
      const passed = (place - last) / speed;
      if (passed <= AFTER * room) {
        return last + passed;
      }
      [from, begin] = [last + AFTER * room * speed, last + AFTER * room];
    }
    let [to, end] = [this.#seconds, this.#seconds];
    if (following !== undefined) {
      const left = (following - place) / speed;
      if (left <= BEFORE * room) {
        return following - left;
      }
      [to, end] = [following - BEFORE * room * speed, following - BEFORE * room];
    }
    return begin + ((place - from) / (to - from)) * (end - begin);
  }

  /**
   * How fast the recording runs on average from this place to the beginning of the nearest note.
   * The library makes its sound out of overlapping blocks. With this speed, each of them has that
   * note at the same moment. With the speed at the place itself, some would have it much too late.
   */
  paceAt(place: number, speed: number): number {
    const next = this.#after(place);
    const [last, following] = [this.#starts[next - 1], this.#starts[next]];
    const isLast =
      following === undefined || (last !== undefined && place - last < following - place);
    const nearest = isLast ? last : following;
    if (nearest === undefined || speed >= 1) {
      return speed;
    }
    const distance = nearest - place;
    return distance === 0 ? 1 : ((nearest - this.inRecording(place, speed)) / distance) * speed;
  }

  /** How many notes have begun at this place. */
  #after(place: number) {
    let [low, high] = [0, this.#starts.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.#starts[middle] ?? 0) <= place) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }
}
