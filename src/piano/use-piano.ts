import { useEffect, useSyncExternalStore } from "react";
import { audioClock } from "~/audio/clock";
import { isHandheld } from "~/handheld";
import { Subscribable } from "~/subscribable";
import { Piano } from "./piano";

type State =
  { status: "loading"; share: number } | { status: "ready"; piano: Piano } | { status: "failed" };

/** There's one for all pages. Its recordings stay, so that the next page can play at once. */
class SharedPiano extends Subscribable {
  #state: State = { status: "loading", share: 0 };
  #isLoading = false;

  readonly state = () => this.#state;

  #change(next: State) {
    this.#state = next;
    this.announce();
  }

  async load() {
    if (this.#isLoading || this.#state.status === "ready") {
      return;
    }
    this.#isLoading = true;
    this.#change({ status: "loading", share: 0 });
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
            this.#change({ status: "loading", share });
          }
        },
      });
      this.#change({ status: "ready", piano });
    } catch {
      abort.abort();
      output.disconnect();
      this.#change({ status: "failed" });
    }
    this.#isLoading = false;
  }
}

const shared = new SharedPiano();

/** The piano, which starts loading when the first page needs it, and again when `retry` is called. */
export function usePiano() {
  const state = useSyncExternalStore(shared.subscribe, shared.state);
  useEffect(() => {
    void shared.load();
  }, []);
  return { state, retry: () => void shared.load() };
}
