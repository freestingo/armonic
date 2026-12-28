/** A mix is split into the piano and everything else. Solo piano doesn't need that. */
export const KINDS = ["mix", "solo"] as const;
export type Kind = (typeof KINDS)[number];

/** What the laptop does with a song: isolate the piano, write down its notes, and then it's done. */
export const STAGES = ["separate", "transcribe", "done"] as const;
export type Stage = (typeof STAGES)[number];
export type Step = Exclude<Stage, "done">;

/**
 * The files that each step makes, next to the original. The study view plays FLAC files, because
 * they can be cut into pieces. So the laptop saves solo piano as one too, whatever it was before.
 */
export const RESULTS: Record<Kind, Record<Step, string[]>> = {
  mix: { separate: ["backing.flac", "piano.flac"], transcribe: ["piano.mid"] },
  solo: { separate: [], transcribe: ["piano.flac", "piano.mid"] },
};
export const isResult = (name: string) =>
  Object.values(RESULTS).some((steps) => Object.values(steps).flat().includes(name));

/** A song as the pages see it. */
export type Song = {
  id: string;
  title: string;
  kind: Kind;
  seconds: number;
  addedBy: string | null;
  addedAt: Date;
  stage: Stage;
  problem: string | null;
};
