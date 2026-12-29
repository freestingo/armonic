import recorded from "./recorded-keys.json" with { type: "json" };

type Level = keyof typeof recorded;

/**
 * The hardest touch that still uses a level. The recordings all have about the same volume,
 * so `trim` only evens out the small differences, and the touch decides how loud a note is.
 */
const LEVELS: { level: Level; upTo: number; trim: number }[] = [
  { level: "pp", upTo: 45, trim: 0.79 },
  { level: "mp", upTo: 70, trim: 0.92 },
  { level: "mf", upTo: 95, trim: 0.98 },
  { level: "ff", upTo: 127, trim: 1 },
];

/**
 * Every recording, as `<level>-<key>`.
 *
 * Most of them have no tones above 12,000 Hz that anyone could hear. Only a hard touch makes the
 * strings ring that high, and the highest keys do. All others sound the same at half the rate.
 */
export const RECORDINGS = LEVELS.flatMap(({ level }) =>
  recorded[level].map((key) => ({
    name: `${level}-${key}`,
    needsFullRate: key >= 105 || (level === "ff" && key >= 48),
  })),
);

/** The recording to play for a key and a touch, how fast to play it, and how loudly. */
export function chooseRecording(midi: number, velocity: number) {
  const { level, trim } = LEVELS.find(({ upTo }) => velocity <= upTo) ?? {
    level: "ff" as const,
    trim: 1,
  };
  const recordedKey = recorded[level].reduce((best, key) =>
    Math.abs(key - midi) < Math.abs(best - midi) ? key : best,
  );
  return {
    file: `${level}-${recordedKey}`,
    recordedKey,
    speed: 2 ** ((midi - recordedKey) / 12),
    volume: trim * (velocity / 127) ** 1.7,
  };
}

/** How long a note takes to die away after its key is released. Low strings need longer. */
export function releaseSeconds(midi: number): number {
  const height = (midi - 21) / 87;
  return 0.55 - 0.35 * height;
}
