import createCore from "virtual:stretch-core";
import { Attacks } from "./attacks";
import { Limiter } from "./limiter";
import type { Recorded } from "./recording";
import { Stretcher } from "./stretcher";
import { Tape } from "./tape";

// This file runs on the browser's audio thread, where nothing else can hold up the music. It's
// loaded separately, so it can't share anything with the page except for messages.

declare const currentFrame: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
type Processor = new (options: { processorOptions: TapeOptions }) => AudioWorkletProcessor;
declare function registerProcessor(name: string, processor: Processor): void;

export type TapeOptions = {
  about: Recorded;
  /** How many channels all tracks have together. */
  sides: number;
  /** When the notes of the song begin, in seconds. */
  starts: number[];
};
/** What the page can tell the tape. Times are in seconds on the audio clock. */
export type TapeMessage =
  | { add: number; sides: Float32Array[] }
  | { forget: number }
  | { play: { from: number; place: number; speed: number } }
  | { stop: true; atOnce: boolean }
  | { close: true };

/** They take a moment to load, so all songs share them. Only one song plays at a time. */
const stretchers = Promise.all([createCore(), createCore()]).then((cores) =>
  cores.map((core) => new Stretcher(core)),
);

registerProcessor(
  "tape",
  class extends AudioWorkletProcessor {
    readonly #tape: Tape;
    #isOpen = true;

    constructor({ processorOptions }: { processorOptions: TapeOptions }) {
      super();
      const { about, sides, starts } = processorOptions;
      const tape = new Tape(about, sampleRate, new Attacks(starts, about.samples / about.rate));
      this.#tape = tape;
      void stretchers.then((ready) => {
        for (const stretcher of ready) {
          stretcher.configure(sides, about.rate);
        }
        tape.use(ready);
      });
      this.port.onmessage = ({ data }: MessageEvent<TapeMessage>) => {
        if ("add" in data) {
          tape.add(data.add, data.sides);
        } else if ("forget" in data) {
          tape.forget(data.forget);
        } else if ("play" in data) {
          const { from, place, speed } = data.play;
          tape.play(Math.round(from * sampleRate), place, speed);
        } else if ("stop" in data) {
          tape.stop(data.atOnce);
        } else {
          tape.stop();
          this.#isOpen = false;
        }
      };
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
      this.#tape.fill(outputs.flat(), currentFrame);
      return this.#isOpen || this.#tape.isBusy;
    }
  },
);

registerProcessor(
  "limiter",
  class extends AudioWorkletProcessor {
    readonly #limiter = new Limiter(sampleRate, 2);

    constructor() {
      super();
      // The page only has one thing to say to it.
      this.port.onmessage = () => this.#limiter.forget();
    }

    process([input = []]: Float32Array[][], [output = []]: Float32Array[][]) {
      this.#limiter.process(input, output);
      return true;
    }
  },
);
