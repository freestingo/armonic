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
