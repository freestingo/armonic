import { heardTime } from "~/audio/clock";
import type { Piano, Note as Sound } from "~/piano/piano";
import type { Music, Note } from "./midi";

/** Leaves enough time to hand over the first notes before they have to sound. */
const LEAD = 0.05;
/** How far ahead the browser gets the notes. A hidden page may only do something once a second. */
const AHEAD = 2;
const PAUSE = 250;

/**
 * Plays the notes of a song, and knows which place in the song can be heard right now. Everything
 * on the screen follows that. All places are in seconds.
 */
export class Playback {
  readonly music: Music;
  readonly seconds: number;
  readonly #context: AudioContext;
  readonly #listeners = new Set<() => void>();
  /** While the song plays, this is where it started. */
  #place = 0;
  /** When it started there, on the audio clock. */
  #since: number | undefined;
  #piano: Piano | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  /** The first note that the browser doesn't have yet. */
  #next = 0;
  #sounds: { sound: Sound; silent: number }[] = [];

  constructor(music: Music, seconds: number, context: AudioContext) {
    this.music = music;
    this.seconds = seconds;
    this.#context = context;
  }

  get playing(): boolean {
    return this.#since !== undefined;
  }

  get place(): number {
    const passed = this.#since === undefined ? 0 : heardTime(this.#context) - this.#since;
    return Math.min(this.seconds, this.#place + Math.max(0, passed));
  }

  /** Goes on from the current place. After the end, that's the beginning. */
  play(piano: Piano) {
    if (!this.playing) {
      this.#piano = piano;
      this.#timer = setInterval(() => this.#handOver(), PAUSE);
      this.#start(this.place < this.seconds ? this.place : 0);
      this.#tell();
    }
  }

  pause() {
    this.#place = this.place;
    this.#since = undefined;
    clearInterval(this.#timer);
    this.#hush();
    this.#tell();
  }

  jumpTo(place: number) {
    const inside = Math.min(this.seconds, Math.max(0, place));
    if (this.playing) {
      this.#hush();
      this.#start(inside);
    } else {
      this.#place = inside;
    }
    this.#tell();
  }

  /** Tells the listener when the song starts, stops or jumps, but not while it simply plays. */
  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  #tell() {
    for (const listener of this.#listeners) {
      listener();
    }
  }

  #start(place: number) {
    this.#place = place;
    this.#since = this.#context.currentTime + LEAD;
    const { notes } = this.music;
    const following = notes.findIndex((note) => note.start >= place);
    this.#next = following < 0 ? notes.length : following;
    // What was struck before and still rings goes on ringing.
    for (const note of notes.slice(0, this.#next)) {
      if (note.silent > place) {
        this.#strike(note);
      }
    }
    this.#handOver();
  }

  /** Hands the next notes to the browser, which plays them at exactly the right moment. */
  #handOver() {
    const prepared = this.#place + this.#context.currentTime - (this.#since ?? 0);
    for (;;) {
      const note = this.music.notes[this.#next];
      if (!note || note.start > prepared + AHEAD) {
        break;
      }
      this.#strike(note);
      this.#next++;
    }
    this.#sounds = this.#sounds.filter(({ silent }) => silent > prepared - 1);
    if (this.place >= this.seconds) {
      this.pause();
    }
  }

  #strike({ key, velocity, start, silent }: Note) {
    const onClock = (place: number) => (this.#since ?? 0) + place - this.#place;
    const since = Math.max(0, this.#place - start);
    const sound = this.#piano?.press(key, velocity, { at: onClock(start + since), since });
    if (sound) {
      sound.release(onClock(silent));
      this.#sounds.push({ sound, silent });
    }
  }

  #hush() {
    for (const { sound } of this.#sounds) {
      sound.silence();
    }
    this.#sounds = [];
  }
}
