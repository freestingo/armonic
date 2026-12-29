import type { Marks } from "./passage";

/** Where someone is in a song, and what they have set for it. */
export type Bookmark = { place: number; speed: number; marks: Marks; repeats: boolean };

const NAME = "open-song";

/**
 * Remembers the song that's open. Phones close pages that nobody sees, and don't tell them before. When
 * such a page loads again, the song opens at the same place.
 */
export function remember(song: string, bookmark: Bookmark) {
  try {
    localStorage.setItem(NAME, JSON.stringify({ song, ...bookmark }));
  } catch {
    // Some browsers don't remember anything. Then the song opens at its beginning.
  }
}

/** Someone has left the song themselves, so the next time it opens at its beginning. */
export function forget() {
  try {
    localStorage.removeItem(NAME);
  } catch {
    // Then there was nothing to forget either.
  }
}

/** The song that was still open when the page was closed. */
export function openSong(): string | undefined {
  const { song } = remembered();
  return typeof song === "string" ? song : undefined;
}

/** Where someone was in this song when the page was closed. */
export function bookmarkIn(song: string): Bookmark | undefined {
  const { place, speed, marks, repeats, ...saved } = remembered();
  const { start, end } = Object(marks);
  const isRight =
    saved.song === song &&
    isBetween(place, 0) &&
    isBetween(speed, 0.25, 2) &&
    (start === undefined || isBetween(start, 0)) &&
    (end === undefined || isBetween(end, start ?? 0));
  return isRight ? { place, speed, marks: { start, end }, repeats: repeats === true } : undefined;
}

const isBetween = (value: unknown, least: number, most = Number.MAX_VALUE): value is number =>
  typeof value === "number" && value >= least && value <= most;

/** Nobody but the browser has checked it, so anything could be there. */
function remembered(): Record<string, unknown> {
  try {
    return Object(JSON.parse(localStorage.getItem(NAME) ?? "{}"));
  } catch {
    return {};
  }
}
