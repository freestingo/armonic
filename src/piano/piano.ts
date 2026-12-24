import { chooseRecording, RECORDINGS, releaseSeconds } from "./recordings";

const FOLDER = "/piano/v1";

/** A note that is sounding. Releasing it lets it die away. */
export type Note = { release(): void };

type LoadOptions = {
  context: BaseAudioContext;
  output: AudioNode;
  /** Called with the share of the recordings that are ready, from 0 to 1. */
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
};

/** A piano that plays recorded notes. It knows nothing about the page it's used on. */
export class Piano {
  readonly #context: BaseAudioContext;
  readonly #output: AudioNode;
  readonly #recordings: Map<string, AudioBuffer>;

  private constructor(
    context: BaseAudioContext,
    output: AudioNode,
    recordings: Map<string, AudioBuffer>,
  ) {
    this.#context = context;
    this.#output = output;
    this.#recordings = recordings;
  }

  /** Fetches every recording. Fails if a single one is missing, so no key stays silent. */
  static async load({ context, output, onProgress, signal }: LoadOptions): Promise<Piano> {
    const recordings = new Map<string, AudioBuffer>();
    await Promise.all(
      RECORDINGS.map(async (name) => {
        const response = await fetch(`${FOLDER}/${name}.ogg`, { signal });
        if (!response.ok) {
          throw new Error(`The recording ${name} answered with status ${response.status}`);
        }
        recordings.set(name, await context.decodeAudioData(await response.arrayBuffer()));
        onProgress?.(recordings.size / RECORDINGS.length);
      }),
    );
    return new Piano(context, output, recordings);
  }

  /** Strikes a key. The velocity goes from 1, barely touched, to 127, as hard as possible. */
  press(midi: number, velocity: number): Note {
    const { file, speed, volume } = chooseRecording(midi, velocity);
    const now = this.#context.currentTime;
    const source = new AudioBufferSourceNode(this.#context, {
      buffer: this.#recordings.get(file) ?? null,
      playbackRate: speed,
    });
    const envelope = new GainNode(this.#context, { gain: volume });
    source.connect(envelope).connect(this.#output);
    source.start(now);

    let released = false;
    return {
      release: () => {
        if (released) {
          return;
        }
        released = true;
        // An exponential fade, like a damper falling onto the string. After five time
        // constants less than 1% is left, so stopping there makes no click.
        const seconds = releaseSeconds(midi);
        const end = this.#context.currentTime;
        envelope.gain.setTargetAtTime(0, end, seconds / 5);
        source.stop(end + seconds * 1.6);
      },
    };
  }
}
