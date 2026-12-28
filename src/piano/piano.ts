import { fetchPatiently } from "./fetch-patiently";
import { chooseRecording, RECORDINGS, releaseSeconds } from "./recordings";

const FOLDER = "/piano/v1";

export type Note = {
  /** Lets go of the key, now or at a moment on the audio clock. The note then dies away. */
  release(at?: number): void;
  /** Ends the note almost at once, even if it hasn't begun yet. */
  silence(): void;
};

type Strike = {
  /** When, on the audio clock. Without it, that's now. */
  at?: number;
  /** How many seconds earlier the key was really struck. The note goes on from there. */
  since?: number;
};

/** How long `silence` takes, in seconds. Cutting a note off at once would click. */
const SILENCING = 0.06;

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
        const file = await fetchPatiently(`${FOLDER}/${name}.ogg`, { signal });
        recordings.set(name, await context.decodeAudioData(file));
        onProgress?.(recordings.size / RECORDINGS.length);
      }),
    );
    return new Piano(context, output, recordings);
  }

  /** The same piano, but its sound goes somewhere else. */
  into(output: AudioNode): Piano {
    return new Piano(this.#context, output, this.#recordings);
  }

  /** Strikes a key. The velocity goes from 1, barely touched, to 127, as hard as possible. */
  press(midi: number, velocity: number, { at = 0, since = 0 }: Strike = {}): Note {
    const { file, speed, volume } = chooseRecording(midi, velocity);
    const now = () => this.#context.currentTime;
    const start = Math.max(at, now());
    const source = new AudioBufferSourceNode(this.#context, {
      buffer: this.#recordings.get(file) ?? null,
      playbackRate: speed,
    });
    const envelope = new GainNode(this.#context, { gain: since > 0 ? 0 : volume });
    if (since > 0) {
      envelope.gain.setTargetAtTime(volume, start, SILENCING / 5);
    }
    source.connect(envelope).connect(this.#output);
    source.start(start, since * speed);

    // An exponential fade, like a damper falling onto the string. After five time constants less
    // than 1% is left, so stopping a little later makes no click.
    const fade = (from: number, seconds: number) => {
      envelope.gain.setTargetAtTime(0, from, seconds / 5);
      source.stop(from + seconds * 1.6);
    };
    let released = false;
    return {
      release: (when = 0) => {
        if (!released) {
          released = true;
          fade(Math.max(when, now()), releaseSeconds(midi));
        }
      },
      silence: () => {
        if (now() < start) {
          source.stop();
        } else {
          envelope.gain.cancelScheduledValues(now());
          fade(now(), SILENCING);
        }
      },
    };
  }
}
