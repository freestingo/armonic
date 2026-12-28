import { useEffect, useSyncExternalStore } from "react";
import { audioClock } from "~/audio/clock";
import { isHandheld } from "~/handheld";
import { Piano } from "./piano";

export type PianoState =
  { status: "loading"; share: number } | { status: "ready"; piano: Piano } | { status: "failed" };

// There's one piano for all pages. Its recordings stay, so that the next page can play at once.
let state: PianoState = { status: "loading", share: 0 };
let loading = false;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function change(next: PianoState) {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

async function load() {
  if (loading || state.status === "ready") {
    return;
  }
  loading = true;
  change({ status: "loading", share: 0 });
  const abort = new AbortController();
  const context = audioClock();
  const output = new GainNode(context, { gain: 0.8 });
  output.connect(context.destination);
  try {
    const piano = await Piano.load({
      context,
      output,
      signal: abort.signal,
      savesMemory: isHandheld(),
      onProgress: (share) => {
        if (!abort.signal.aborted) {
          change({ status: "loading", share });
        }
      },
    });
    change({ status: "ready", piano });
  } catch {
    abort.abort();
    output.disconnect();
    change({ status: "failed" });
  }
  loading = false;
}

/** The piano, which starts loading when the first page needs it, and again when `retry` is called. */
export function usePiano() {
  const current = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    void load();
  }, []);
  return { state: current, retry: () => void load() };
}
