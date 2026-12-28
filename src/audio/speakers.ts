import { audioClock } from "./clock";
import processors from "./processors?worker&url";

let limiter: AudioNode | undefined;

/** Loads the code that the browser runs on its audio thread. It has to be there first. */
export async function loadSpeakers() {
  if (!limiter) {
    const clock = audioClock();
    await clock.audioWorklet.addModule(processors);
    limiter ??= new AudioWorkletNode(clock, "limiter", {
      ...{ channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2] },
    });
    limiter.connect(clock.destination);
  }
}

/**
 * Where all sounds of the study view come together. However many there are, they don't distort. A
 * recording on its own comes out exactly as it is.
 */
export function speakers(): AudioNode {
  if (!limiter) {
    throw new Error("The speakers aren't loaded yet");
  }
  return limiter;
}
