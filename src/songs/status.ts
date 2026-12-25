import type { Laptop } from "~/server/processing";
import type { Song } from "./song";

export type Status =
  | { kind: "waiting" | "done" }
  | { kind: "failed"; problem: string }
  | { kind: "working"; doing: string; share: number; timeLeft: string | undefined };

/** What's happening with a song, for the list. */
export function statusOf(song: Song, laptop: Laptop): Status {
  if (song.problem !== null) {
    return { kind: "failed", problem: song.problem };
  }
  if (song.stage === "done") {
    return { kind: "done" };
  }
  const { working } = laptop;
  if (laptop.status !== "here" || working?.song !== song.id) {
    return { kind: "waiting" };
  }
  return {
    kind: "working",
    doing: song.stage === "separate" ? "Isolating the piano" : "Writing down the notes",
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
  const hours = Math.floor(minutes / 60);
  const rest = Math.round((minutes % 60) / 10) * 10;
  return `about ${hours} h ${rest === 60 ? 50 : rest} min left`;
}
