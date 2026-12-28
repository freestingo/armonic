import type { Passage } from "~/audio/recording";
import type { Music } from "./midi";

/** What someone has marked so far. */
export type Marks = Partial<Passage>;

/** A mark belongs to the nearest note, if there's one this many seconds away. */
const NEAR = 0.25;
/** It's right before its note, so that nothing of it gets lost. */
const BEFORE = 0.03;
/** A shorter passage would only stutter. */
const SHORTEST = 0.5;

/**
 * Nobody clicks at exactly the right moment. So a mark moves to the beginning of a note, and then
 * a passage of a few bars also repeats in rhythm.
 */
function nearestTo({ notes }: Music, place: number): number {
  const distance = (start: number) => Math.abs(start - place);
  const nearest = notes.reduce(
    (best, { start }) => (distance(start) < distance(best) ? start : best),
    Number.POSITIVE_INFINITY,
  );
  return distance(nearest) <= NEAR ? Math.max(0, nearest - BEFORE) : place;
}

export function beginAt({ end }: Marks, music: Music, place: number): Marks {
  const start = nearestTo(music, place);
  // An end that comes before it belonged to another passage.
  return end !== undefined && end - start >= SHORTEST ? { start, end } : { start };
}

/** Without a beginning before it, the passage begins with the song. */
export function endAt({ start = 0 }: Marks, music: Music, place: number): Passage {
  const end = nearestTo(music, place);
  return end - start >= SHORTEST ? { start, end } : { start: 0, end: Math.max(end, SHORTEST) };
}
