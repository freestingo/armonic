import { useCallback, useEffect, useState } from "react";
import { Piano } from "./piano";

export type PianoState =
  { status: "loading"; share: number } | { status: "ready"; piano: Piano } | { status: "failed" };

/** Loads the piano when the page opens, and again when `retry` is called. */
export function usePiano() {
  const [state, setState] = useState<PianoState>({ status: "loading", share: 0 });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt has to load again
  useEffect(() => {
    const abort = new AbortController();
    const context = new AudioContext({ latencyHint: "interactive" });
    const output = new GainNode(context, { gain: 0.8 });
    output.connect(context.destination);
    // Browsers keep a page silent until someone touches it. Waking up fails if the page
    // starts over at that very moment, as "Try again" does. Then the new sound wakes up.
    const wakeUp = () => void context.resume().catch(() => {});
    window.addEventListener("pointerdown", wakeUp, { capture: true });

    setState({ status: "loading", share: 0 });
    Piano.load({
      context,
      output,
      signal: abort.signal,
      onProgress: (share) => {
        if (!abort.signal.aborted) {
          setState({ status: "loading", share });
        }
      },
    }).then(
      (piano) => !abort.signal.aborted && setState({ status: "ready", piano }),
      () => {
        if (!abort.signal.aborted) {
          abort.abort();
          setState({ status: "failed" });
        }
      },
    );
    return () => {
      abort.abort();
      window.removeEventListener("pointerdown", wakeUp, { capture: true });
      void context.close();
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((previous) => previous + 1), []);
  return { state, retry };
}
