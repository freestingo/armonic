import { useCallback, useEffect, useState } from "react";
import { audioClock } from "~/audio/clock";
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
    const context = audioClock();
    const output = new GainNode(context, { gain: 0.8 });
    output.connect(context.destination);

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
      output.disconnect();
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((previous) => previous + 1), []);
  return { state, retry };
}
