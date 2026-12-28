/** Phones only accept a click as a touch, but that comes too late for a key of the piano. */
const TOUCHES = ["pointerdown", "click", "keydown"];

let context: AudioContext | undefined;

/**
 * Everything that Armonic plays runs off this one clock, so that nothing can drift apart.
 * Browsers keep it asleep until someone touches the page.
 */
export function audioClock(): AudioContext {
  if (!context) {
    const clock = new AudioContext({ latencyHint: "interactive" });
    for (const touch of TOUCHES) {
      window.addEventListener(touch, () => wake(clock), { capture: true });
    }
    context = clock;
  }
  return context;
}

/**
 * If the sound is already awake, it has to be left alone. Safari would throw away what's about to
 * be played, and start its output again, with every finger that touches the screen.
 */
function wake(clock: AudioContext) {
  if (clock.state !== "running") {
    void clock.resume().catch(() => {});
  }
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
