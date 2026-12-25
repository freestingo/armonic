let context: AudioContext | undefined;

/**
 * Everything that Armonic plays runs off this one clock, so that nothing can drift apart.
 * Browsers keep it asleep until someone touches the page.
 */
export function audioClock(): AudioContext {
  if (!context) {
    const clock = new AudioContext({ latencyHint: "interactive" });
    window.addEventListener("pointerdown", () => void clock.resume().catch(() => {}), {
      capture: true,
    });
    context = clock;
  }
  return context;
}
