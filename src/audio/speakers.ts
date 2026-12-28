import { audioClock, whenSilenced } from "./clock";
import processors from "./processors?worker&url";

let limiter: AudioNode | undefined;

/** Loads the code that the browser runs on its audio thread. It has to be there first. */
export async function loadSpeakers() {
  if (!limiter) {
    const clock = audioClock();
    await clock.audioWorklet.addModule(processors);
    limiter ??= connectLimiter(clock);
  }
}

function connectLimiter(clock: AudioContext): AudioNode {
  const node = new AudioWorkletNode(clock, "limiter", {
    ...{ channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2] },
  });
  node.connect(clock.destination);
  // If a phone takes the sound away, the last few milliseconds are still on their way through it.
  // Without this, they'd be heard as soon as the sound is back.
  whenSilenced(() => {
    if (clock.state !== "running") {
      node.port.postMessage("forget");
    }
  });
  return node;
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
