import { heardTime } from "~/audio/clock";
import type { Recording } from "~/audio/recording";
import type { Piano, Note as Sound } from "~/piano/piano";
import type { Music, Note } from "./midi";

/** Leaves enough time to hand over the first notes before they have to sound. */
const LEAD = 0.05;
/** How far ahead the browser gets the notes. A hidden page may only do something once a second. */
const AHEAD = 2;
const PAUSE = 250;
/**
 * How many seconds of the recording have to be there to go on. With less than the other number,
 * the song waits. That's before the sound runs out, also if the page only looks once a second.
 */
const [ENOUGH, TOO_LITTLE] = [2, 1.5];

/** While it waits, the song wants to go on, but the recording isn't there yet. */
type State = "paused" | "waiting" | "playing";
type PlaysAlong = Pick<Recording, "follow" | "readyUntil" | "play" | "stop" | "subscribe">;

/**
 * Plays the notes of a song together with its recording, and knows which place in the song can be
 * heard right now. Everything on the screen follows that. All places are in seconds.
 */
export class Playback {
  readonly music: Music;
  readonly seconds: number;
  readonly #context: AudioContext;
  readonly #recording: PlaysAlong;
  readonly #listeners = new Set<() => void>();
  #state: State = "paused";
  /** While the song plays, this is where it started. */
  #place = 0;
  /** When it started there, on the audio clock. */
  #since = 0;
  #piano: Piano | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  /** The first note that the browser doesn't have yet. */
  #next = 0;
  #sounds: { sound: Sound; silent: number }[] = [];

  constructor(music: Music, seconds: number, context: AudioContext, recording: PlaysAlong) {
    this.music = music;
    this.seconds = seconds;
    this.#context = context;
    this.#recording = recording;
    recording.subscribe(() => {
      if (this.#goOnIfReady()) {
        this.#tell();
      }
    });
  }

  get state(): State {
    return this.#state;
  }

  get place(): number {
    if (this.#state !== "playing") {
      return this.#place;
    }
    const passed = heardTime(this.#context) - this.#since;
    return Math.min(this.seconds, this.#place + Math.max(0, passed));
  }

  /** Goes on from the current place. After the end, that's the beginning. */
  play(piano: Piano) {
    if (this.#state === "paused") {
      this.#piano = piano;
      this.#timer = setInterval(() => this.#look(), PAUSE);
      this.#wait(this.#place < this.seconds ? this.#place : 0);
      this.#tell();
    }
  }

  pause() {
    this.#stop(this.place);
    this.#tell();
  }

  jumpTo(place: number) {
    const inside = Math.min(this.seconds, Math.max(0, place));
    if (this.#state === "paused" || inside === this.seconds) {
      this.#stop(inside);
    } else {
      this.#wait(inside);
    }
    this.#tell();
  }

  /** Tells the listener when the song starts, stops, waits or jumps, but not while it plays. */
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

  /** Stays at this place, in silence. */
  #halt(place: number) {
    this.#place = place;
    this.#recording.stop();
    for (const { sound } of this.#sounds) {
      sound.silence();
    }
    this.#sounds = [];
    this.#recording.follow(place);
  }

  #stop(place: number) {
    clearInterval(this.#timer);
    this.#halt(place);
    this.#state = "paused";
  }

  /** Goes on from this place as soon as the recording is ready, which it mostly is right away. */
  #wait(place: number) {
    this.#halt(place);
    this.#state = "waiting";
    this.#goOnIfReady();
  }

  #goOnIfReady(): boolean {
    if (this.#state !== "waiting" || !this.#isReady(this.#place, ENOUGH)) {
      return false;
    }
    this.#state = "playing";
    this.#start();
    return true;
  }

  #isReady(place: number, seconds: number) {
    return this.#recording.readyUntil(place) >= place + seconds;
  }

  #start() {
    this.#since = this.#context.currentTime + LEAD;
    this.#recording.play(this.#since, this.#place);
    const { notes } = this.music;
    const following = notes.findIndex((note) => note.start >= this.#place);
    this.#next = following < 0 ? notes.length : following;
    // What was struck before and still rings goes on ringing.
    for (const note of notes.slice(0, this.#next)) {
      if (note.silent > this.#place) {
        this.#strike(note);
      }
    }
    this.#handOver(this.#place);
  }

  /** Has to happen regularly while the song plays or waits. */
  #look() {
    if (this.#state === "waiting") {
      this.#recording.follow(this.#place);
      return;
    }
    // The browser is already busy with this place, a little ahead of what can be heard.
    const prepared = this.#place + this.#context.currentTime - this.#since;
    this.#recording.follow(prepared);
    if (this.place >= this.seconds) {
      this.pause();
    } else if (this.#isReady(prepared, TOO_LITTLE)) {
      this.#handOver(prepared);
    } else {
      this.#wait(this.place);
      this.#tell();
    }
  }

  /** Hands the next notes to the browser, which plays them at exactly the right moment. */
  #handOver(prepared: number) {
    for (;;) {
      const note = this.music.notes[this.#next];
      if (!note || note.start > prepared + AHEAD) {
        break;
      }
      this.#strike(note);
      this.#next++;
    }
    this.#sounds = this.#sounds.filter(({ silent }) => silent > prepared - 1);
  }

  #strike({ key, velocity, start, silent }: Note) {
    const onClock = (place: number) => this.#since + place - this.#place;
    const since = Math.max(0, this.#place - start);
    const sound = this.#piano?.press(key, velocity, { at: onClock(start + since), since });
    if (sound) {
      sound.release(onClock(silent));
      this.#sounds.push({ sound, silent });
    }
  }
}
