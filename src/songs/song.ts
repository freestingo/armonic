/** A mix is split into the piano and everything else. Solo piano doesn't need that. */
export const KINDS = ["mix", "solo"] as const;
export type Kind = (typeof KINDS)[number];

/** A song as the pages see it. */
export type Song = {
  id: string;
  title: string;
  kind: Kind;
  seconds: number;
  addedBy: string | null;
  addedAt: Date;
};
