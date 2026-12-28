/** One of the 88 keys. `left` and `width` are fractions of the keyboard's width. */
export type Key = { midi: number; name: string; black: boolean; left: number; width: number };

export const LOWEST_KEY = 21;
export const HIGHEST_KEY = 108;

const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const WHITE_KEYS = 52;
const BLACK_WIDTH = 0.58;
/** How far a black key's middle is from the gap between its neighbours, in white keys. */
const BLACK_SHIFT: Record<string, number> = { "C♯": -0.1, "D♯": 0.1, "F♯": -0.13, "A♯": 0.13 };

export const KEYS: Key[] = buildKeys();

/** The keys that people look for first to find their way. */
export const isC = ({ midi }: Key) => midi % 12 === 0;

export function keyName(midi: number): string {
  return `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

/**
 * How hard a key is struck (1 to 127) when it's pressed at a height from 0, the back of
 * the key, to 1, its front edge. A finger at the front has more leverage too.
 */
export function touchFromPosition(height: number): number {
  const within = Math.min(1, Math.max(0, height));
  return Math.round(28 + within * 92);
}

function buildKeys(): Key[] {
  const keys: Key[] = [];
  let whitesBefore = 0;
  for (let midi = LOWEST_KEY; midi <= HIGHEST_KEY; midi++) {
    const note = NAMES[midi % 12] ?? "";
    const black = note.includes("♯");
    const middle = whitesBefore + (BLACK_SHIFT[note] ?? 0);
    const [left, width] = black ? [middle - BLACK_WIDTH / 2, BLACK_WIDTH] : [whitesBefore, 1];
    keys.push({
      midi,
      name: keyName(midi),
      black,
      left: left / WHITE_KEYS,
      width: width / WHITE_KEYS,
    });
    whitesBefore += black ? 0 : 1;
  }
  return keys;
}
