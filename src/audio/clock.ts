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
      window.addEventListener(touch, () => void clock.resume().catch(() => {}), { capture: true });
    }
    context = clock;
  }
  return context;
}

/**
 * The moment on this clock that can be heard right now. `currentTime` is ahead of it, because
 * browsers prepare their sound a little earlier: about 50 ms on a laptop, and more with wireless
 * headphones. It also moves in small jumps, so pictures that followed it would jerk.
 */
export function heardTime(clock: AudioContext): number {
  const { contextTime = 0, performanceTime = 0 } = clock.getOutputTimestamp();
  if (clock.state !== "running" || performanceTime === 0) {
    return contextTime;
  }
  // Right after the clock has slept, the browser's answer is still from before that.
  const passed = (performance.now() - performanceTime) / 1000;
  return Math.min(clock.currentTime, contextTime + passed);
}

/**
 * Keeps many loud notes at once from distorting. Everything else only gets slightly louder. The
 * result has to be connected to something.
 */
export function safetyNet(clock: AudioContext): AudioNode {
  const loudest = { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.15 };
  return new DynamicsCompressorNode(clock, loudest);
}
