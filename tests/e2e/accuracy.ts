import type { Music, Note, Stretch } from "./midi";

/** A note counts as found if the right key starts at most this many seconds early or late. */
const TOLERANCE = 0.05;

export type Accuracy = {
  /** Known notes that were found, together with what was found. */
  found: { known: Note; found: Note }[];
  missed: Note[];
  /** Notes that nobody played. */
  invented: Note[];
  /** How many milliseconds the found notes are early or late, on average. */
  offBy: number;
  /** How many seconds too long or too short the found notes are, on average. */
  lengthOffBy: number;
  /**
   * How well loud and soft notes were told apart: 1 means perfectly, and 0 that the numbers have
   * nothing to do with how hard the keys were struck.
   */
  touch: number;
  /** The share of the time for which it's right whether the pedal is down. */
  pedal: number;
};

/**
 * How good the real models have to be. The numbers come from the first measurements, which are
 * in docs/stages/2-upload-to-midi.md. Only change them with the owner's approval.
 */
export const PASS_MARK = {
  found: 0.95,
  invented: 0.05,
  offBy: 10,
  lengthOffBy: 0.2,
  touch: 0.85,
  pedal: 0.8,
};

/** Compares the notes that were found with the ones that were played. */
export function compare(known: Music, result: Music): Accuracy {
  const left = [...result.notes];
  const found: Accuracy["found"] = [];
  const missed: Note[] = [];
  for (const note of known.notes) {
    const distance = (other: Note) => Math.abs(other.start - note.start);
    const [nearest] = left
      .filter((other) => other.key === note.key && distance(other) <= TOLERANCE)
      .sort((a, b) => distance(a) - distance(b));
    if (nearest) {
      found.push({ known: note, found: nearest });
      left.splice(left.indexOf(nearest), 1);
    } else {
      missed.push(note);
    }
  }
  const late = found.map((pair) => Math.abs(pair.found.start - pair.known.start) * 1000);
  const length = ({ start, end }: Note) => end - start;
  const longer = found.map((pair) => Math.abs(length(pair.found) - length(pair.known)));
  return {
    found,
    missed,
    invented: left,
    offBy: average(late),
    lengthOffBy: average(longer),
    touch: correlation(
      found.map((pair) => pair.known.velocity),
      found.map((pair) => pair.found.velocity),
    ),
    pedal: agreement(known, result),
  };
}

/** The measurements in one line, for the log. */
export function inWords({ found, missed, invented, ...accuracy }: Accuracy): string {
  return [
    `${found.length} of ${found.length + missed.length} notes found`,
    `${invented.length} invented`,
    `${accuracy.offBy.toFixed(1)} ms early or late`,
    `${accuracy.lengthOffBy.toFixed(2)} s too long or too short`,
    `touch ${accuracy.touch.toFixed(2)}`,
    `pedal right ${(accuracy.pedal * 100).toFixed(0)}% of the time`,
  ].join(", ");
}

/** What isn't good enough, in words. Nothing means that it passed. */
export function shortcomings(
  { found, missed, invented, offBy, lengthOffBy, touch, pedal }: Accuracy,
  mark = PASS_MARK,
): string[] {
  const played = found.length + missed.length;
  if (found.length === 0) {
    return [`None of the ${played} notes were found`];
  }
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  // Written this way around, a result that isn't a number doesn't pass either.
  return [
    !(found.length >= mark.found * played) &&
      `Only ${found.length} of ${played} notes were found, and it has to be ${percent(mark.found)}`,
    !(invented.length <= mark.invented * played) &&
      `${invented.length} notes were invented, for ${played} real ones`,
    !(offBy <= mark.offBy) && `Notes are ${offBy.toFixed(1)} ms early or late on average`,
    !(lengthOffBy <= mark.lengthOffBy) &&
      `Notes are ${lengthOffBy.toFixed(2)} s too long or too short on average`,
    !(touch >= mark.touch) && `The touch only agrees by ${touch.toFixed(2)}`,
    !(pedal >= mark.pedal) && `The pedal is only right ${percent(pedal)} of the time`,
  ].filter((problem) => problem !== false);
}

const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

function correlation(a: number[], b: number[]) {
  const [middleA, middleB] = [average(a), average(b)];
  const together = (x: number[], middleX: number, y: number[], middleY: number) =>
    x.reduce((sum, value, i) => sum + (value - middleX) * ((y[i] ?? 0) - middleY), 0);
  const spread = together(a, middleA, a, middleA) * together(b, middleB, b, middleB);
  // If all of them are the same, they say nothing about the others.
  return spread === 0 ? 0 : together(a, middleA, b, middleB) / Math.sqrt(spread);
}

/** Looks every hundredth of a second, from the first key to the last. */
function agreement(known: Music, result: Music) {
  const isDown = (pedal: Stretch[], time: number) =>
    pedal.some(({ start, end }) => start <= time && time < end);
  const from = Math.min(...known.notes.map((note) => note.start));
  const to = Math.max(...[...known.notes, ...known.pedal].map(({ end }) => end));
  const moments = Array.from({ length: Math.ceil((to - from) * 100) }, (_, i) => from + i / 100);
  const right = moments.filter((at) => isDown(known.pedal, at) === isDown(result.pedal, at));
  return right.length / moments.length;
}
