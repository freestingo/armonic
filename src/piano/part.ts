import { KEYS, LOWEST_KEY } from "./keys";

/** The part of the keyboard that fills the screen, in shares of the whole keyboard's width. */
export type Part = { left: number; width: number };
/** Where two fingers are across the screen, from 0, its left edge, to 1. */
export type Fingers = [number, number];

export const WHOLE: Part = { left: 0, width: 1 };

const WHITE_KEYS = KEYS.filter(({ black }) => !black).length;
/** With fewer white keys than in two octaves, nobody could tell where on the piano they are. */
const FEWEST = 14;
/** With two fingers, someone can get as close as one octave. */
const CLOSEST = 8 / WHITE_KEYS;

/** The part with every key that a song uses. It begins and ends with a whole white key. */
export function partWith(used: number[]): Part {
  const keys = used.flatMap((midi) => KEYS[midi - LOWEST_KEY] ?? []);
  if (keys.length === 0) {
    return WHOLE;
  }
  // Counted in white keys from the left end of the keyboard. A black key lies between two of them.
  const from = Math.floor(Math.min(...keys.map(({ left }) => left)) * WHITE_KEYS + 1e-9);
  const to = Math.ceil(Math.max(...keys.map((key) => key.left + key.width)) * WHITE_KEYS - 1e-9);
  const count = Math.max(FEWEST, to - from);
  const first = within(from - Math.floor((count - (to - from)) / 2), 0, WHITE_KEYS - count);
  return { left: first / WHITE_KEYS, width: count / WHITE_KEYS };
}

/** Two fingers have moved. The keys stay under them, as far as there are any. */
export function pulled(part: Part, from: Fingers, to: Fingers): Part {
  const width = within((part.width * apart(from)) / apart(to), CLOSEST, 1);
  const underneath = part.left + middle(from) * part.width;
  return { left: within(underneath - middle(to) * width, 0, 1 - width), width };
}

const middle = ([one, other]: Fingers) => (one + other) / 2;
/** Fingers can't be in the same place, but one above the other. */
const apart = ([one, other]: Fingers) => Math.max(0.05, Math.abs(one - other));
const within = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));
