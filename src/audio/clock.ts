import { isHandheld } from "~/handheld";

declare global {
  interface Navigator {
    /** What a page wants to do with its sound. Only Safari asks for that. */
    readonly audioSession?: { type: string };
  }
}

/** Phones only accept a click as a touch, but that comes too late for a key of the piano. */
const TOUCHES = ["pointerdown", "click", "keydown"];
/** Before the sound falls asleep, the last notes may still fade out for so many milliseconds. */
const FAREWELL = 600;

let context: AudioContext | undefined;
/** Everything that has to stop when nobody hears it any more. */
const playing = new Set<() => void>();
let bedtime: ReturnType<typeof setTimeout> | undefined;

/**
 * Everything that Armonic plays runs off this one clock, so that nothing can drift apart.
 * Browsers keep it asleep until someone touches the page.
 */
export function audioClock(): AudioContext {
  if (!context) {
    if (navigator.audioSession) {
      // Otherwise, nobody would hear anything on an iPhone in silent mode.
      navigator.audioSession.type = "playback";
    }
    const clock = new AudioContext({ latencyHint: "interactive" });
    for (const touch of TOUCHES) {
      window.addEventListener(touch, () => wake(clock), { capture: true });
    }
    watch(clock);
    context = clock;
  }
  return context;
}

/**
 * If the sound is already awake, it has to be left alone. Safari would throw away what's about to
 * be played, and start its output again, with every finger that touches the screen.
 */
function wake(clock: AudioContext) {
  clearTimeout(bedtime);
  if (clock.state !== "running") {
    void clock.resume().catch(() => {});
  }
}

/** Notices when nobody hears Armonic any more. */
function watch(clock: AudioContext) {
  // Phones take the sound away when they need it themselves, for a call for example.
  let wasAwake = false;
  clock.addEventListener("statechange", () => {
    const isAwake = clock.state === "running";
    if (wasAwake && !isAwake) {
      fallSilent(clock);
    }
    wasAwake = isAwake;
  });
  // The phone was locked, or someone has opened another app. On a laptop, music goes on behind
  // another tab.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && isHandheld()) {
      fallSilent(clock);
    }
  });
}

/**
 * Pauses everything, and lets the sound sleep until the next touch. If it stayed awake, Safari would
 * get into trouble: it stops the page, but not its sound. After that, there's sometimes nothing to
 * hear any more, although the clock claims to run (WebKit bugs 263627 and 276687).
 */
function fallSilent(clock: AudioContext) {
  for (const stop of playing) {
    stop();
  }
  clearTimeout(bedtime);
  bedtime = setTimeout(() => void clock.suspend().catch(() => {}), FAREWELL);
}

/** Calls `stop` as soon as nobody hears Armonic any more, for example because of a call. */
export function whenSilenced(stop: () => void): () => void {
  playing.add(stop);
  return () => {
    playing.delete(stop);
  };
}

/** The latest answer of `heardTime` for each clock. */
const latest = new WeakMap<AudioContext, number>();

/**
 * The moment on this clock that can be heard right now. `currentTime` is ahead of it, because
 * browsers prepare their sound a little earlier: about 50 ms on a laptop, and more with wireless
 * headphones. It also moves in small jumps, so pictures that followed it would jerk.
 */
export function heardTime(clock: AudioContext): number {
  // Browsers sometimes correct their answer by up to half a millisecond, but time never goes back.
  const heard = Math.max(latest.get(clock) ?? 0, askFor(clock));
  latest.set(clock, heard);
  return heard;
}

function askFor(clock: AudioContext): number {
  const { contextTime = 0, performanceTime = 0 } = clock.getOutputTimestamp();
  if (clock.state !== "running" || performanceTime === 0) {
    return contextTime;
  }
  // Right after the clock has slept, the browser's answer is still from before that.
  const passed = (performance.now() - performanceTime) / 1000;
  return Math.min(clock.currentTime, contextTime + passed);
}
