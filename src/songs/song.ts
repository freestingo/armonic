/** A mix is split into the piano and everything else. Solo piano doesn't need that. */
export const KINDS = ["mix", "solo"] as const;
export type Kind = (typeof KINDS)[number];

/** What the laptop does with a song: isolate the piano, write down its notes, and then it's done. */
export const STAGES = ["separate", "transcribe", "done"] as const;
export type Stage = (typeof STAGES)[number];
export type Step = Exclude<Stage, "done">;

/** The files that each step makes, next to the original. */
export const RESULTS = {
  separate: ["backing.flac", "piano.flac"],
  transcribe: ["piano.mid"],
} as const satisfies Record<Step, string[]>;
export const isResult = (name: string) =>
  Object.values(RESULTS)
    .flat()
    .some((r) => r === name);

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
