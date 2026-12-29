import { heardTime } from "~/audio/clock";
import type { Passage, Recording } from "~/audio/recording";
import type { Piano, Note as Sound } from "~/piano/piano";
import type { Bookmark } from "./bookmark";
import type { Music, Note } from "./midi";
import { beginAt, endAt, type Marks } from "./passage";

/** Leaves enough time to hand over the first notes before they have to sound. */
const LEAD = 0.05;
/** The same for a change while the song plays, which takes more preparation and may be later. */
const LEAD_FOR_CHANGES = 0.15;
/** How far ahead the browser gets the notes. A hidden page may only do something once a second. */
const AHEAD = 2;
const PAUSE = 250;
/**
 * How many seconds of the recording have to be there to go on. With less than the other number,
 * the song waits. That's before the sound runs out, also if the page only looks once a second.
 */
const [ENOUGH, TOO_LITTLE] = [2, 1.5];

/** While it waits, the song wants to go on, but the recording isn't there yet, or the sound sleeps. */
type State = "paused" | "waiting" | "playing";
type PlaysAlong = Pick<Recording, "follow" | "readyUntil" | "play" | "stop" | "subscribe">;
/** From a moment on the audio clock on, the song plays from this place, until the next run begins. */
type Run = { from: number; place: number; speed: number };
type Struck = {
  note: Note;
  run: Run;
  sound: Sound;
  /** When it's released or silenced, on the audio clock. */
  until: number;
};

/** The moment on the audio clock at which a run gets to a place. */
const momentIn = ({ from, place, speed }: Run, wanted: number) => from + (wanted - place) / speed;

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
  /** Where the song is while it doesn't play. */
  #place = 0;
  #speed = 1;
  #marks: Marks = {};
  #repeats = false;
  /** What can be heard now, and what's planned after that. */
  #runs: Run[] = [];
  #piano: Piano | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  /** The first note that the browser doesn't have yet in the latest run. */
  #next = 0;
  #struck: Struck[] = [];

  /** The song begins at its beginning, or where the bookmark is. */
  constructor(
    music: Music,
    seconds: number,
    context: AudioContext,
    recording: PlaysAlong,
    bookmark?: Bookmark,
  ) {
    this.music = music;
    this.seconds = seconds;
    this.#context = context;
    this.#recording = recording;
    recording.subscribe(this.#tryToGoOn);
    if (bookmark) {
      this.#place = Math.min(seconds, bookmark.place);
      this.#speed = bookmark.speed;
      this.#marks = bookmark.marks;
      this.#repeats = bookmark.repeats && bookmark.marks.end !== undefined;
      recording.follow(this.#place, this.#needed);
    }
  }

  get state(): State {
    return this.#state;
  }

  get place(): number {
    return this.#state === "playing" ? this.#placeAt(heardTime(this.#context)) : this.#place;
  }

  /** 1 is as fast as the recording. */
  get speed(): number {
    return this.#speed;
  }

  /** The passage that someone has marked, or only its beginning. It doesn't have to repeat. */
  get marks(): Marks {
    return this.#marks;
  }

  get repeats(): boolean {
    return this.#repeats;
  }

  /** Everything that it takes to go on from here another time. */
  get bookmark(): Bookmark {
    const { place, speed, marks, repeats } = this;
    return { place, speed, marks, repeats };
  }

  /** The passage that repeats. */
  get #passage(): Passage | undefined {
    const { start, end } = this.#marks;
    return this.#repeats && start !== undefined && end !== undefined ? { start, end } : undefined;
  }

  /**
   * What has to stay loaded besides the next part of the song: the passage. As long as it has no
   * end, or doesn't repeat, that's its beginning, so that the song can go back there at once.
   */
  get #needed(): Passage | undefined {
    const { start } = this.#marks;
    const beginning = start === undefined ? start : { start, end: Number.POSITIVE_INFINITY };
    return this.#passage ?? beginning;
  }

  /** Goes on from the current place. After the end, that's the beginning. */
  play(piano: Piano) {
    if (this.#state === "paused") {
      this.#piano = piano;
      this.#timer = setInterval(() => this.#look(), PAUSE);
      this.#context.addEventListener("statechange", this.#tryToGoOn);
      this.#wait(this.#place < this.seconds ? this.#place : (this.#passage?.start ?? 0));
      this.#tell();
    }
  }

  pause() {
    this.#stop(this.place);
    this.#tell();
  }

  /** Back to the beginning, which is that of the passage if one repeats. */
  stop() {
    this.#stop(this.#passage?.start ?? 0);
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

  /** Makes the song faster or slower, also while it plays. */
  changeSpeed(speed: number) {
    this.#speed = speed;
    this.#change();
  }

  /** The passage begins with the note that can be heard right now. */
  markBeginning() {
    this.#marks = beginAt(this.#marks, this.music, this.place);
    this.#repeats &&= this.#marks.end !== undefined;
    this.#change();
  }

  /** It ends before the note that can be heard right now, and repeats from now on. */
  markEnd() {
    this.#marks = endAt(this.#marks, this.music, this.place);
    this.repeat(true);
  }

  /** Repeats the passage from now on, or lets the song go on after it. */
  repeat(isOn: boolean) {
    this.#repeats = isOn;
    this.#change(this.#passage);
  }

  /** Tells the listener when something about the song changes, but not while it simply plays. */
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

  #placeAt(moment: number): number {
    const run = this.#runs.findLast(({ from }) => from <= moment) ?? this.#runs[0];
    const passed = run ? run.place + Math.max(0, moment - run.from) * run.speed : this.#place;
    return Math.min(this.seconds, passed);
  }

  /** The passage that this place belongs to. After its end, the song simply goes on. */
  #passageAt(place: number): Passage | undefined {
    return this.#passage && place < this.#passage.end ? this.#passage : undefined;
  }

  /** Stays at this place, in silence. */
  #halt(place: number) {
    this.#place = place;
    this.#runs = [];
    this.#recording.stop();
    for (const { sound } of this.#struck) {
      sound.silence();
    }
    this.#struck = [];
    this.#recording.follow(place, this.#needed);
  }

  #stop(place: number) {
    clearInterval(this.#timer);
    this.#context.removeEventListener("statechange", this.#tryToGoOn);
    this.#halt(place);
    this.#state = "paused";
  }

  /** Goes on from this place as soon as everything is ready, which it mostly is right away. */
  #wait(place: number) {
    this.#halt(place);
    this.#state = "waiting";
    this.#goOnIfReady();
  }

  readonly #tryToGoOn = () => {
    if (this.#goOnIfReady()) {
      this.#tell();
    }
  };

  #goOnIfReady(): boolean {
    const isAwake = this.#context.state === "running";
    if (this.#state !== "waiting" || !isAwake || !this.#isReady(this.#place, ENOUGH)) {
      return false;
    }
    this.#state = "playing";
    const from = this.#context.currentTime + LEAD;
    this.#begin({ from, place: this.#place, speed: this.#speed });
    this.#handOver();
    return true;
  }

  /** Whether enough of the recording is there to play from this place on for so many seconds. */
  #isReady(place: number, seconds: number): boolean {
    const passage = this.#passageAt(place);
    const until = place + seconds * this.#speed;
    const isThere = (from: number, to: number) => this.#recording.readyUntil(from) >= to;
    if (!passage || until <= passage.end) {
      return isThere(place, until);
    }
    const again = Math.min(passage.end, passage.start + until - passage.end);
    return isThere(place, passage.end) && isThere(passage.start, again);
  }

  /**
   * Something is different from now on, but the song goes on without a gap. If it's already behind
   * a passage that it should be in, it goes back to the beginning of that.
   */
  #change(passage?: Passage) {
    const isBehind = (place: number) => passage !== undefined && place >= passage.end;
    const from = this.#context.currentTime + LEAD_FOR_CHANGES;
    const place = this.#state === "playing" ? this.#placeAt(from) : this.#place;
    const next = isBehind(place) ? passage?.start : undefined;
    if (this.#state !== "playing") {
      this.#place = next ?? place;
      this.#recording.follow(this.#place, this.#needed);
      this.#goOnIfReady();
    } else if (passage && !this.#isReady(next ?? place, ENOUGH)) {
      // The beginning of the passage may be far away. Without its recording, only the notes would play.
      this.#wait(next ?? this.place);
    } else {
      // What was planned for later gets planned again.
      this.#runs = this.#runs.filter((run) => run.from < from);
      const current = this.#runs.at(-1);
      this.#struck = this.#struck.filter(({ note, run, sound }) => {
        const stays = this.#runs.includes(run) && (run !== current || note.start < place);
        if (!stays) {
          sound.silence();
        }
        return stays;
      });
      this.#begin({ from, place: next ?? place, speed: this.#speed }, next === undefined);
      this.#handOver();
    }
    this.#tell();
  }

  /** Plans what comes after the latest run. It either goes on from the same place, or jumps. */
  #begin(run: Run, isSamePlace = false) {
    this.#runs.push(run);
    this.#recording.play(run.from, run.place, run.speed);
    for (const struck of this.#struck) {
      if (struck.until > run.from) {
        struck.until = isSamePlace ? momentIn(run, struck.note.silent) : run.from;
        if (isSamePlace) {
          struck.sound.release(struck.until);
        } else {
          struck.sound.silence(struck.until);
        }
      }
    }
    const { notes } = this.music;
    const following = notes.findIndex((note) => note.start >= run.place);
    this.#next = following < 0 ? notes.length : following;
    if (!isSamePlace) {
      // What was struck before this place and still rings there goes on ringing.
      for (const note of notes.slice(0, this.#next)) {
        if (note.silent > run.place) {
          this.#strike(note, run);
        }
      }
    }
  }

  /** Has to happen regularly while the song plays or waits. */
  #look() {
    if (this.#state === "waiting") {
      this.#recording.follow(this.#place, this.#needed);
      return;
    }
    // The browser is already busy with this place, a little ahead of what can be heard.
    const prepared = this.#placeAt(this.#context.currentTime);
    this.#recording.follow(prepared, this.#needed);
    if (this.place >= this.seconds && !this.#passageAt(this.#runs.at(-1)?.place ?? 0)) {
      this.pause();
    } else if (this.#isReady(prepared, TOO_LITTLE)) {
      this.#handOver();
    } else {
      this.#wait(this.place);
      this.#tell();
    }
  }

  /** Hands the next notes to the browser, which plays them at exactly the right moment. */
  #handOver() {
    const now = this.#context.currentTime;
    for (;;) {
      const run = this.#runs.at(-1);
      if (!run) {
        return;
      }
      const passage = this.#passageAt(run.place);
      const note = this.music.notes[this.#next];
      if (note && note.start < (passage?.end ?? Number.POSITIVE_INFINITY)) {
        if (momentIn(run, note.start) > now + AHEAD) {
          break;
        }
        this.#strike(note, run);
        this.#next++;
      } else if (passage && momentIn(run, passage.end) <= now + AHEAD) {
        const from = momentIn(run, passage.end);
        this.#begin({ from, place: passage.start, speed: run.speed });
      } else {
        break;
      }
    }
    // What's over can still be heard for a moment.
    const isOver = (moment: number) => moment < now - 1;
    this.#struck = this.#struck.filter(({ until }) => !isOver(until));
    this.#runs = this.#runs.filter((_, i) => !isOver(this.#runs[i + 1]?.from ?? now));
  }

  #strike(note: Note, run: Run) {
    const since = Math.max(0, run.place - note.start) / run.speed;
    const at = momentIn(run, Math.max(run.place, note.start));
    const sound = this.#piano?.press(note.key, note.velocity, { at, since });
    if (sound) {
      const until = momentIn(run, note.silent);
      sound.release(until);
      this.#struck.push({ note, run, sound, until });
    }
  }
}
