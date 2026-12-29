import { useSyncExternalStore } from "react";
import type { Playback } from "./playback";

/** What's marked in a song, and whether it repeats. */
export function usePassage(playback: Playback) {
  const marks = useSyncExternalStore(playback.subscribe, () => playback.marks);
  const repeats = useSyncExternalStore(playback.subscribe, () => playback.repeats);
  return { ...marks, repeats };
}
