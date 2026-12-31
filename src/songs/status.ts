import type { Laptop } from "~/server/processing";
import type { Song } from "./song";

export type Status =
  | { kind: "waiting" | "done" }
  | { kind: "failed"; problem: string }
  | {
      kind: "working";
      doing: string;
      /** The name of the laptop that does it, if it has one. */
      laptop: string;
      share: number;
      timeLeft: string | undefined;
    };

/** What's happening with a song, for the list. */
export function statusOf(song: Song, laptops: Laptop[]): Status {
  if (song.problem !== null) {
    return { kind: "failed", problem: song.problem };
  }
  if (song.stage === "done") {
    return { kind: "done" };
  }
  const isOnIt = ({ working }: Laptop) => working?.song === song.id && working.stage === song.stage;
  const { name = "", working } = laptops.find(isOnIt) ?? {};
  if (!working) {
    return { kind: "waiting" };
  }
  return {
    kind: "working",
    doing: song.stage === "separate" ? "Isolating the piano" : "Writing down the notes",
    laptop: name,
    share: working.share,
    timeLeft: working.secondsLeft === undefined ? undefined : timeLeft(working.secondsLeft),
  };
}

/** Nobody can say it to the second, so nobody should read it that way. */
export function timeLeft(seconds: number): string {
  if (seconds < 60) {
    return "less than a minute left";
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `about ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  }
  const tens = Math.round(minutes / 10) * 10;
  const [hours, rest] = [Math.floor(tens / 60), tens % 60];
  if (rest > 0) {
    return `about ${hours} h ${rest} min left`;
  }
  return `about ${hours} ${hours === 1 ? "hour" : "hours"} left`;
}
