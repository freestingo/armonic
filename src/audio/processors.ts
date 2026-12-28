import { Limiter } from "./limiter";
import type { Recorded } from "./recording";
import { Tape } from "./tape";

// This file runs on the browser's audio thread, where nothing else can hold up the music. It's
// loaded separately, so it can't share anything with the page except for messages.

declare const currentFrame: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
type Processor = new (options: { processorOptions: Recorded }) => AudioWorkletProcessor;
declare function registerProcessor(name: string, processor: Processor): void;

/** What the page can tell the tape. Times are in seconds on the audio clock. */
export type TapeMessage =
  | { add: number; sides: Float32Array[] }
  | { forget: number }
  | { play: { from: number; place: number } }
  | { stop: true }
  | { close: true };

registerProcessor(
  "tape",
  class extends AudioWorkletProcessor {
    #isOpen = true;

    constructor({ processorOptions }: { processorOptions: Recorded }) {
      super();
      const tape = new Tape(processorOptions, sampleRate);
      this.port.onmessage = ({ data }: MessageEvent<TapeMessage>) => {
        if ("add" in data) {
          tape.add(data.add, data.sides);
        } else if ("forget" in data) {
          tape.forget(data.forget);
        } else if ("play" in data) {
          tape.play(Math.round(data.play.from * sampleRate), data.play.place);
        } else if ("stop" in data) {
          tape.stop();
        } else {
          this.#isOpen = false;
        }
      };
      this.process = (_input, outputs) => {
        tape.fill(outputs.flat(), currentFrame);
        return this.#isOpen;
      };
    }

    process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  },
);

registerProcessor(
  "limiter",
  class extends AudioWorkletProcessor {
    readonly #limiter = new Limiter(sampleRate, 2);

    process([input = []]: Float32Array[][], [output = []]: Float32Array[][]) {
      this.#limiter.process(input, output);
      return true;
    }
  },
);
