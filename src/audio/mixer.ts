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
/**
 * How far ahead a change is planned. Browsers tell the page the time a little late, Firefox by up to
 * 12 ms. A change that should have begun by then would start with a jump.
 */
const LEAD = 0.02;

/** A change of a volume, and when it begins on the audio clock. */
type Fade = { from: number; to: number; start: number };
type Channel = { input: GainNode; fade: Fade };

/** The keys that someone clicks have no slider. They're a little softer than the loudest sound. */
const KEYS = 0.7;
/** The last sounds of a song may still die away for so many milliseconds. */
const FAREWELL = 1000;

/** Sets how loud each sound of a song is. This browser remembers it for the next song. */
export class Mixer {
  /** Where the sound of the clicked keys goes in. */
  readonly keys: AudioNode;
  readonly #context: BaseAudioContext;
  readonly #output: AudioNode;
  readonly #channels: Map<Sound, Channel>;
  readonly #listeners = new Set<() => void>();
  #volumes = remembered();
  #closing: ReturnType<typeof setTimeout> | undefined;

  constructor(context: BaseAudioContext, output: AudioNode) {
    this.#context = context;
    this.#output = output;
    this.keys = new GainNode(context, { gain: KEYS });
    this.#channels = new Map(
      SOUNDS.map((sound) => {
        const gain = gainOf(this.#volumes[sound]);
        const input = new GainNode(context, { gain });
        return [sound, { input, fade: { from: gain, to: gain, start: 0 } }];
      }),
    );
  }

  /** Connects everything to the output. Before that, there's nothing to hear. */
  open() {
    clearTimeout(this.#closing);
    for (const node of this.#nodes) {
      node.connect(this.#output);
    }
  }

  /** Disconnects everything again. Otherwise, the browser would keep it for every song. */
  close() {
    this.#closing = setTimeout(() => {
      for (const node of this.#nodes) {
        node.disconnect();
      }
    }, FAREWELL);
  }

  get #nodes(): AudioNode[] {
    return [this.keys, ...[...this.#channels.values()].map(({ input }) => input)];
  }

  /** Where a sound has to go in. */
  input(sound: Sound): AudioNode {
    return this.#channel(sound).input;
  }

  #channel(sound: Sound): Channel {
    const channel = this.#channels.get(sound);
    if (!channel) {
      throw new Error(`There's no volume for ${sound}`);
    }
    return channel;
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
    this.#fadeTo(this.#channel(sound), gainOf(volume));
    remember(this.#volumes);
    for (const listener of this.#listeners) {
      listener();
    }
  }

  #fadeTo(channel: Channel, to: number) {
    const start = this.#context.currentTime + LEAD;
    // If the volume is still changing, it goes on from where it will be by then.
    const from = valueAt(channel.fade, start);
    channel.fade = { from, to, start };
    const { gain } = channel.input;
    gain.cancelScheduledValues(start);
    gain.linearRampToValueAtTime(from, start);
    gain.linearRampToValueAtTime(to, start + FADE);
  }
}

const valueAt = ({ from, to, start }: Fade, time: number) =>
  from + (to - from) * Math.min(1, Math.max(0, (time - start) / FADE));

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
