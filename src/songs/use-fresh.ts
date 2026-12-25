import { useCallback, useEffect, useRef, useState } from "react";

const PAUSE = 2000;

/**
 * Keeps something from the server up to date while the page is visible. If the server doesn't
 * answer, what's there stays, and the next attempt follows soon.
 */
export function useFresh<T>(first: T, load: () => Promise<T>) {
  const [value, setValue] = useState(first);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    const next = await load();
    // An older answer that arrives late would bring back a song that was just deleted.
    if (mine === latest.current) {
      setValue(next);
    }
  }, [load]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const goOn = () => {
      timer = setTimeout(async () => {
        if (document.visibilityState === "visible") {
          await refresh().catch(() => {});
        }
        if (!stopped) {
          goOn();
        }
      }, PAUSE);
    };
    goOn();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  return { value, refresh };
}
