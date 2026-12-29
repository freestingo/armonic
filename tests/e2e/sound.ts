import type { Page } from "@playwright/test";

type Tap = {
  rate: number;
  startedAt: number;
  left: string;
  right: string;
  presses: number[];
  delays: number[];
  latency: number;
  pauses: Pause[];
};
/** Silence that isn't from the page, counted in samples. See `unbroken`. */
type Pause = { at: number; length: number };
/**
 * How long the sound of a busy computer may stand still: a tenth of a second, and this share of the
 * time. GitHub's machines have lost up to half a percent.
 */
const BUSY = { once: 0.1, share: 0.02 };

/**
 * Listens to everything the page plays, like a microphone inside the browser. It works
 * without a sound card, and the app doesn't know about it.
 */
export async function listenTo(page: Page) {
  await page.addInitScript(tapEveryOutput);
  return {
    /**
     * Browsers keep a page's sound asleep until someone touches the page. Playwright's commands
     * count as a touch, so a test that needs a sleeping page has to put it to sleep.
     */
    fallAsleep: () => page.evaluate(() => window.soundTap.fallAsleep()),
    /** What was played so far, up to the moment of asking. */
    heard: async () => {
      const tap: Tap = await page.evaluate(() => window.soundTap.read());
      return new Heard(tap);
    },
  };
}

/** A stretch of sound. All times are clock times in milliseconds, like `Date.now()`. */
export class Heard {
  readonly rate: number;
  readonly startedAt: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** When the mouse or a finger went down. */
  readonly presses: number[];
  /** How long after each press a sound began, in milliseconds. Not a number if it wasn't silent before. */
  readonly delays: number[];
  /**
   * The browser prepares its sound a little ahead. This is how many milliseconds later than the
   * times here someone hears it.
   */
  readonly latency: number;
  readonly pauses: Pause[];

  constructor(tap: Tap) {
    const decode = (text: string) =>
      new Float32Array(new Uint8Array(Buffer.from(text, "base64")).buffer);
    this.rate = tap.rate;
    this.startedAt = tap.startedAt;
    this.left = decode(tap.left);
    this.right = decode(tap.right);
    this.presses = tap.presses;
    this.delays = tap.delays;
    this.latency = tap.latency;
    this.pauses = tap.pauses;
  }

  /** When a sound begins between these times. What still rings from before doesn't count. */
  onset(from: number, to: number) {
    const part = this.mono(from, to);
    const loudest = (sound: Float32Array) =>
      sound.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    const before = loudest(part.subarray(0, this.rate * 0.05));
    const index = part.findIndex((value) => Math.abs(value) > Math.max(0.0015, before * 3));
    return index < 0 ? Number.NaN : from + (index / this.rate) * 1000;
  }

  /**
   * When the loudest sound between these times has reached a quarter of its strength. At another
   * speed, a recording has a faint shadow before each attack, which doesn't count.
   */
  attack(from: number, to: number) {
    const part = this.mono(from, to);
    const loudest = part.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    return from + (part.findIndex((value) => Math.abs(value) > loudest / 4) / this.rate) * 1000;
  }

  /**
   * When half of the sound between these times is over. After a short sound in one piece, that's
   * soon. If it was torn apart, most of it comes later.
   */
  halfway(from: number, to: number) {
    const power = this.mono(from, to).map((value) => value * value);
    const all = power.reduce((sum, value) => sum + value, 0);
    let sum = 0;
    const index = power.findIndex((value) => {
      sum += value;
      return sum >= all / 2;
    });
    return from + (index / this.rate) * 1000;
  }

  /** Loudness in decibels. 0 is as loud as possible, and below -70 is silence. */
  level(from: number, to: number) {
    const part = this.mono(from, to);
    const power = part.reduce((sum, value) => sum + value * value, 0) / Math.max(1, part.length);
    return 10 * Math.log10(power + 1e-12);
  }

  /** How far the sound is from the pitch of a key, in cents. 100 cents are one key. */
  centsFrom(midi: number, from: number, to: number) {
    const part = this.mono(from, to);
    const period = this.rate / (440 * 2 ** ((midi - 69) / 12));
    let best = { lag: period, score: Number.NEGATIVE_INFINITY };
    for (let lag = period / 1.5; lag <= period * 1.5; lag += period / 600) {
      let score = 0;
      let [a, b] = [0, 0];
      for (let i = 0; i + lag + 1 < part.length && i < period * 60; i++) {
        const left = Math.floor(i + lag);
        const share = i + lag - left;
        const later = (part[left] ?? 0) * (1 - share) + (part[left + 1] ?? 0) * share;
        const now = part[i] ?? 0;
        score += now * later;
        a += now * now;
        b += later * later;
      }
      score /= Math.sqrt(a * b) + 1e-12;
      best = score > best.score + 0.002 ? { lag, score } : best;
    }
    return 1200 * Math.log2(period / best.lag);
  }

  /** The share of sharp, high sound. It doesn't depend on the volume. */
  brightness(from: number, to: number) {
    const part = this.mono(from, to);
    const change = part.reduce((sum, v, i) => sum + (i ? (v - (part[i - 1] ?? 0)) ** 2 : 0), 0);
    const power = part.reduce((sum, value) => sum + value * value, 0);
    return Math.sqrt(change / (power + 1e-12));
  }

  /** The biggest jump between two neighbouring samples. A click shows up as a big one. */
  biggestJump(from: number, to: number) {
    const part = this.mono(from, to);
    return part.reduce((max, v, i) => (i ? Math.max(max, Math.abs(v - (part[i - 1] ?? 0))) : 0), 0);
  }

  /** The sound as a stereo WAV file. */
  toWav() {
    const file = Buffer.alloc(44 + this.left.length * 4);
    file.write("RIFF", 0);
    file.writeUInt32LE(file.length - 8, 4);
    file.write("WAVEfmt ", 8);
    file.writeUInt32LE(16, 16);
    file.writeUInt16LE(1, 20);
    file.writeUInt16LE(2, 22);
    file.writeUInt32LE(this.rate, 24);
    file.writeUInt32LE(this.rate * 4, 28);
    file.writeUInt16LE(4, 32);
    file.writeUInt16LE(16, 34);
    file.write("data", 36);
    file.writeUInt32LE(file.length - 44, 40);
    this.left.forEach((value, i) => {
      const sides = [value, this.right[i] ?? 0];
      sides.forEach((side, s) => {
        const limited = Math.max(-1, Math.min(1, side));
        file.writeInt16LE(Math.round(limited * 32767), 44 + i * 4 + s * 2);
      });
    });
    return file;
  }

  /**
   * On a busy computer, all sound stands still for a few milliseconds now and then. This recording
   * then has a pause, so that the times in it stay right. From this time on, `unbroken` leaves such
   * pauses out, and every sample follows the one that the page has made before it. That's what it
   * takes to compare the sound with a file, or to look for gaps that the page itself has made.
   *
   * If the sound stands still for much longer than that, the page itself needs too much computing
   * power, and that's a mistake.
   */
  unbroken(since: number): Heard {
    const first = Math.round(((since - this.startedAt) / 1000) * this.rate);
    const pauses = this.pauses.filter(({ at }) => at >= first);
    const all = pauses.reduce((sum, { length }) => sum + length, 0);
    const [lost, seconds] = [all, this.left.length - first].map((samples) => samples / this.rate);
    if ((lost ?? 0) > BUSY.once + BUSY.share * (seconds ?? 0)) {
      const long = `${lost?.toFixed(2)} of ${seconds?.toFixed(1)} seconds`;
      throw new Error(`All sound stood still for ${long}. That's too much for a busy computer`);
    }
    const join = (sound: Float32Array) => {
      const joined = new Float32Array(sound.length - all);
      let [from, to] = [0, 0];
      for (const { at, length } of [...pauses, { at: sound.length, length: 0 }]) {
        joined.set(sound.subarray(from, at), to);
        to += at - from;
        from = at + length;
      }
      return joined;
    };
    const before = this.pauses.filter(({ at }) => at < first);
    return this.#withSound(join(this.left), join(this.right), before);
  }

  /** The same without these recordings, which someone began to hear at this time. */
  without(sounds: Float32Array[], began: number): Heard {
    const first = Math.round(((began - this.startedAt) / 1000) * this.rate);
    const left = this.mono(this.startedAt, Number.POSITIVE_INFINITY).map((value, i) =>
      sounds.reduce((rest, sound) => rest - (sound[i - first] ?? 0), value),
    );
    return this.#withSound(left);
  }

  /** Only the low tones, such as those of a piano. The clicks of a metronome disappear. */
  low(): Heard {
    return this.#filtered(20, (before, now, after) => (before + 2 * now + after) / 4);
  }

  /** Only the highest tones, such as the clicks of a metronome. A piano disappears. */
  high(): Heard {
    return this.#filtered(3, (before, now, after) => (2 * now - before - after) / 4);
  }

  /** Makes a new sound out of each sample and its neighbours, several times. */
  #filtered(times: number, mix: (before: number, now: number, after: number) => number): Heard {
    let sound = this.mono(this.startedAt, Number.POSITIVE_INFINITY);
    for (let i = 0; i < times; i++) {
      const around = sound;
      sound = around.map((now, k) => mix(around[k - 1] ?? now, now, around[k + 1] ?? now));
    }
    return this.#withSound(sound);
  }

  #withSound(left: Float32Array, right = left, pauses = this.pauses): Heard {
    const { rate, startedAt, presses, delays, latency } = this;
    const about = { rate, startedAt, presses, delays, latency, pauses };
    return Object.assign(new Heard({ ...about, left: "", right: "" }), { left, right });
  }

  /** The same with what another page has played later. */
  followedBy(later: Heard): Heard {
    const from = Math.round(((later.startedAt - this.startedAt) / 1000) * this.rate);
    const [left, right] = (["left", "right"] as const).map((side) => {
      const sound = new Float32Array(Math.max(this[side].length, from + later[side].length));
      sound.set(this[side]);
      sound.set(later[side], from);
      return sound;
    });
    const pauses = later.pauses.map(({ at, length }) => ({ at: at + from, length }));
    return this.#withSound(left ?? this.left, right, [...this.pauses, ...pauses]);
  }

  /** What was heard between these times, with both sides mixed together. */
  mono(from: number, to: number) {
    const index = (time: number) =>
      Math.min(
        this.left.length,
        Math.max(0, Math.round(((time - this.startedAt) / 1000) * this.rate)),
      );
    const [start, end] = [index(from), index(to)];
    return Float32Array.from(
      this.left.subarray(start, end),
      (value, i) => (value + (this.right[start + i] ?? 0)) / 2,
    );
  }
}

declare global {
  interface Window {
    soundTap: { read(): Promise<Tap>; fallAsleep(): Promise<void> };
  }
}

/** Runs in the page, before the app's own code. */
function tapEveryOutput() {
  const recorder = `
    registerProcessor("sound-tap", class extends AudioWorkletProcessor {
      process([input]) {
        const left = input[0] ?? new Float32Array(128);
        this.port.postMessage({ at: Date.now(), time: currentTime, left: left.slice(), right: (input[1] ?? left).slice() });
        return true;
      }
    });`;
  type Block = { at: number; time: number; left: Float32Array; right: Float32Array };
  const blocks: Block[] = [];
  type Press = { at: number; context: BaseAudioContext | undefined; time: number; block: number };
  const presses: Press[] = [];
  let latest: BaseAudioContext | undefined;
  const taps = new WeakMap<BaseAudioContext, AudioNode>();
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => AudioNode;
  const later = setTimeout;
  /** While the page has let its sound sleep, or the phone has taken it away. In clock times. */
  const naps: { from: number; to: number }[] = [];
  let rate = 48000;

  function tapOf(context: BaseAudioContext) {
    const existing = taps.get(context);
    if (existing) {
      return existing;
    }
    const tap = new GainNode(context);
    taps.set(context, tap);
    rate = context.sampleRate;
    latest = context;
    let wasAwake = context.state === "running";
    context.addEventListener("statechange", () => {
      const isAwake = context.state === "running";
      if (wasAwake && !isAwake) {
        naps.push({ from: Date.now(), to: Number.POSITIVE_INFINITY });
      } else if (isAwake) {
        Object.assign(naps.at(-1) ?? {}, { to: Date.now() });
      }
      wasAwake = isAwake;
    });
    const url = URL.createObjectURL(new Blob([recorder], { type: "text/javascript" }));
    void context.audioWorklet.addModule(url).then(
      () => {
        const node = new AudioWorkletNode(context, "sound-tap", { outputChannelCount: [2] });
        node.port.onmessage = ({ data }) => blocks.push(data);
        connect.call(tap, node);
        connect.call(node, context.destination);
      },
      () => {
        // The page closed this sound again before the recorder was ready.
      },
    );
    return tap;
  }

  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    const result = connect.apply(this, args);
    if (args[0] === this.context.destination) {
      connect.call(this, tapOf(this.context));
    }
    return result;
  } as typeof AudioNode.prototype.connect;

  addEventListener(
    "pointerdown",
    ({ timeStamp }) =>
      presses.push({
        at: performance.timeOrigin + timeStamp,
        context: latest?.state === "running" ? latest : undefined,
        time: latest?.currentTime ?? 0,
        block: blocks.length,
      }),
    { capture: true },
  );

  const isSound = (value: number) => Math.abs(value) > 0.0015;

  // Counted on the sound's own clock, which is exact. If the page was still silent when the
  // key was pressed, the time it took to wake up is added.
  function delayAfter({ at, context, time, block }: Press) {
    const wakingUp = context ? 0 : (blocks[block]?.at ?? Number.POSITIVE_INFINITY) - at;
    const before = blocks.slice(Math.max(0, block - 20), block).filter((b) => b.time < time);
    if (before.some(({ left }) => left.some(isSound))) {
      return Number.NaN;
    }
    for (const { time: start, left } of blocks.slice(Math.max(0, block - 20))) {
      const index = left.findIndex(isSound);
      if (start >= time && index >= 0) {
        return wakingUp + (start + index / rate - time) * 1000;
      }
    }
    return Number.POSITIVE_INFINITY;
  }

  window.soundTap = {
    async fallAsleep() {
      await (latest as AudioContext | undefined)?.suspend();
    },
    async read() {
      // The latest sound is still on its way here. So this waits for some that's certainly newer than
      // the question. If the page's sound sleeps, there won't be any.
      const asked = Date.now();
      const isBehind = () => (blocks.at(-1)?.at ?? 0) < asked + 50 && Date.now() < asked + 500;
      while ((latest as AudioContext | undefined)?.state === "running" && isBehind()) {
        await new Promise((over) => later(over, 5));
      }
      // `time` counts samples exactly, but stands still while the page has no sound. `at` is
      // the real clock. The browser makes a few blocks at once, so only the first of them
      // tells the time. A busy computer makes it a little late, never early, so the one that
      // was least late within half a second shows how the two belong together.
      const lateness = blocks.map(({ at, time }, i) =>
        i === 0 || at > (blocks[i - 1]?.at ?? 0) ? at - time * 1000 : Number.POSITIVE_INFINITY,
      );
      // While it slept, `time` stood still. So what comes after that has nothing to do with what was
      // before.
      const hasSlept = (i: number) => {
        const [before, after] = [blocks[i - 1]?.at ?? 0, blocks[i]?.at ?? 0];
        return after - before > 100 && naps.some(({ from, to }) => from < after && to > before);
      };
      const size = Math.ceil(rate / 128 / 4);
      const groups: { best: number; blocks: number; stretch: number }[] = [];
      const groupOf = blocks.map((_, i) => {
        const [group, slept] = [groups.at(-1), i > 0 && hasSlept(i)];
        if (!group || slept || group.blocks === size) {
          const stretch = (group?.stretch ?? 0) + (slept ? 1 : 0);
          groups.push({ best: Number.POSITIVE_INFINITY, blocks: 0, stretch });
        }
        const own = groups.at(-1);
        if (own) {
          own.best = Math.min(own.best, lateness[i] ?? own.best);
          own.blocks++;
        }
        return groups.length - 1;
      });
      const clock = blocks.map(({ time }, i) => {
        const g = groupOf[i] ?? 0;
        const around = [groups[g - 1], groups[g], groups[g + 1]].flatMap((group) =>
          group && group.stretch === groups[g]?.stretch ? [group.best] : [],
        );
        return time * 1000 + Math.min(...around);
      });
      const startedAt = clock[0] ?? Date.now();
      const isQuiet = (side: Float32Array | undefined) => !side?.some(isSound);
      let position = 0;
      const pauses: Pause[] = [];
      const positions = clock.map((moment, i) => {
        const real = Math.round(((moment - startedAt) / 1000) * rate);
        // On a busy computer, the sound stands still for a few milliseconds now and then. In
        // silence, the recording makes up for that at once. While something plays, that would add
        // a gap, so it waits until there was really no sound for a while.
        const ignored = isQuiet(blocks[i]?.left) && isQuiet(blocks[i]?.right) ? 0.005 : 0.06;
        const slept = groups[groupOf[i] ?? 0]?.stretch !== groups[groupOf[i - 1] ?? 0]?.stretch;
        if (real > position + (slept ? 0 : rate * ignored)) {
          // If the page itself wanted silence, the computer isn't to blame for it.
          if (!slept) {
            pauses.push({ at: position, length: real - position });
          }
          position = real;
        }
        position += 128;
        return position - 128;
      });
      // The browser knows when which moment of the sound comes out of the speakers.
      const { contextTime = 0, performanceTime = 0 } =
        (latest as AudioContext | undefined)?.getOutputTimestamp() ?? {};
      const madeAt = clock.at(-1) ?? startedAt;
      const heardAt =
        performance.timeOrigin +
        performanceTime +
        ((blocks.at(-1)?.time ?? 0) - contextTime) * 1000;
      const latency = performanceTime > 0 ? heardAt - madeAt : 0;
      const join = (side: "left" | "right") => {
        const all = new Float32Array(position);
        blocks.forEach((block, i) => {
          all.set(block[side], positions[i]);
        });
        const bytes = new Uint8Array(all.buffer);
        let text = "";
        for (let i = 0; i < bytes.length; i += 32768) {
          text += String.fromCharCode(...bytes.subarray(i, i + 32768));
        }
        return btoa(text);
      };
      return {
        rate,
        startedAt,
        left: join("left"),
        right: join("right"),
        presses: presses.map(({ at }) => at),
        delays: presses.map(delayAfter),
        latency,
        pauses,
      };
    },
  };
}
