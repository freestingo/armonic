import { useEffect, useEffectEvent, useState } from "react";
import type { Playback } from "./playback";

/**
 * Calls `show` with the current place in the song: once for every picture while it plays, and
 * after every jump.
 */
export function usePlace(playback: Playback, show: (place: number) => void) {
  const showNow = useEffectEvent(() => show(playback.place));
  useEffect(() => {
    let next = 0;
    const picture = () => {
      showNow();
      next = playback.state === "playing" ? requestAnimationFrame(picture) : 0;
    };
    const start = () => {
      cancelAnimationFrame(next);
      picture();
    };
    start();
    const unsubscribe = playback.subscribe(start);
    return () => {
      unsubscribe();
      cancelAnimationFrame(next);
    };
  }, [playback]);
}

/** Something about the current place, such as its second. The page only changes when that does. */
export function useAtPlace<T>(playback: Playback, read: (place: number) => T): T {
  const [value, setValue] = useState(() => read(playback.place));
  usePlace(playback, (place) => setValue(read(place)));
  return value;
}
