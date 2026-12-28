/** Everything in a song that has a volume of its own. */
export const SOUNDS = ["backing", "piano", "original", "midi"] as const;
export type Sound = (typeof SOUNDS)[number];
export type Volume = {
  /** Where its slider stands, from 0 to 100. */
  level: number;
  isOn: boolean;
};
export type Volumes = Record<Sound, Volume>;

const NAME = "volumes";
/**
 * At first, the MIDI piano is about as loud as a real one, and all sounds together still have some
 * room. In a loud song at full volume, the limiter would have to turn them down all the time.
 */
const FIRST: Volumes = {
  backing: { level: 70, isOn: true },
  piano: { level: 70, isOn: true },
  original: { level: 70, isOn: true },
  midi: { level: 70, isOn: true },
};
/** How long a change takes, in seconds. Without that, it would crackle. */
const FADE = 0.03;

/** Sets how loud each sound of a song is. This browser remembers it for the next song. */
export class Mixer {
  readonly #context: BaseAudioContext;
  readonly #inputs: Map<Sound, GainNode>;
  readonly #listeners = new Set<() => void>();
  #volumes = remembered();

  constructor(context: BaseAudioContext, output: AudioNode) {
    this.#context = context;
    this.#inputs = new Map(
      SOUNDS.map((sound) => {
        const input = new GainNode(context, { gain: gainOf(this.#volumes[sound]) });
        input.connect(output);
        return [sound, input];
      }),
    );
  }

  /** Where a sound has to go in. */
  input(sound: Sound): AudioNode {
    const input = this.#inputs.get(sound);
    if (!input) {
      throw new Error(`There's no volume for ${sound}`);
    }
    return input;
  }

  readonly volumes = () => this.#volumes;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  change(sound: Sound, change: Partial<Volume>) {
    const volume = { ...this.#volumes[sound], ...change };
    this.#volumes = { ...this.#volumes, [sound]: volume };
    const { gain } = this.input(sound) as GainNode;
    const now = this.#context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(gainOf(volume), now + FADE);
    remember(this.#volumes);
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

/** Ears notice a change of a loud sound less than one of a soft sound. This evens it out. */
const gainOf = ({ level, isOn }: Volume) => (isOn ? (level / 100) ** 2 : 0);

/** What was set the last time. Nobody but the browser has checked it, so anything could be there. */
function remembered(): Volumes {
  let saved: Partial<Record<string, Partial<Volume>>> = {};
  try {
    saved = Object(JSON.parse(localStorage.getItem(NAME) ?? "{}"));
  } catch {
    // Some browsers don't remember anything, and nothing has to be readable.
  }
  const volumes = { ...FIRST };
  for (const sound of SOUNDS) {
    const { level, isOn } = saved[sound] ?? {};
    if (typeof level === "number" && level >= 0 && level <= 100 && typeof isOn === "boolean") {
      volumes[sound] = { level, isOn };
    }
  }
  return volumes;
}

function remember(volumes: Volumes) {
  try {
    localStorage.setItem(NAME, JSON.stringify(volumes));
  } catch {
    // Then the next song starts with the first volumes again.
  }
}
