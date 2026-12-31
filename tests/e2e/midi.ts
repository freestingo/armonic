import { parseMidi } from "midi-file";
import { midiFile, note, pedal as pedalAt } from "../../scripts/midi";
import { KEYS } from "../../src/piano/keys";

/** All times are in seconds. The velocity says how hard the key was struck, from 1 to 127. */
export type Note = { key: number; velocity: number; start: number; end: number };
export type Stretch = { start: number; end: number };
export type Music = {
  notes: Note[];
  /** While the pedal was down. */
  pedal: Stretch[];
};

/**
 * Reads the notes and the pedal of a MIDI file. It doesn't ask the app for them. Otherwise, a
 * mistake there would also change what the tests expect.
 */
export function readMidi(file: Buffer): Music {
  const { header, tracks } = parseMidi(file);
  const { ticksPerBeat } = header;
  if (!ticksPerBeat) {
    throw new Error("This MIDI file doesn't count in beats");
  }
  const events = tracks.flatMap((track) => {
    let tick = 0;
    return track.map((event) => {
      tick += event.deltaTime;
      return { tick, event };
    });
  });

  const music: Music = { notes: [], pedal: [] };
  const sounding = new Map<number, Note>();
  let pressed: Stretch | undefined;
  let [time, lastTick, secondsPerBeat] = [0, 0, 0.5];
  for (const { tick, event } of events.sort((a, b) => a.tick - b.tick)) {
    time += ((tick - lastTick) / ticksPerBeat) * secondsPerBeat;
    lastTick = tick;
    if (event.type === "setTempo") {
      secondsPerBeat = event.microsecondsPerBeat / 1e6;
    } else if (event.type === "noteOn") {
      const { noteNumber: key, velocity } = event;
      const struck = { key, velocity, start: time, end: time };
      sounding.set(key, struck);
      music.notes.push(struck);
    } else if (event.type === "noteOff") {
      const released = sounding.get(event.noteNumber);
      sounding.delete(event.noteNumber);
      if (released) {
        released.end = time;
      }
    } else if (event.type === "controller" && event.controllerType === 64) {
      if (event.value >= 64 && !pressed) {
        pressed = { start: time, end: time };
        music.pedal.push(pressed);
      } else if (event.value < 64 && pressed) {
        pressed.end = time;
        pressed = undefined;
      }
    }
  }
  return music;
}

/** Notes with these names, such as "C4 F♯4", which start at these times and are held this long. */
export function tune(names: string, starts: number[], length = 0.25, velocity = 80): Note[] {
  return names.split(" ").map((name, i) => {
    const key = KEYS.find((one) => one.name === name)?.midi;
    const start = starts[i];
    if (key === undefined || start === undefined) {
      throw new Error(`${name} isn't a key, or has no start`);
    }
    return { key, velocity, start, end: start + length };
  });
}

const TICKS = 960;
/** What happens at the same moment does so in this order. */
const ORDER = ["noteOff", "noteOn", "controller"];

/** Makes the MIDI file that the laptop would hand in for this music. */
export function writeMidi({ notes, pedal }: Music): Buffer {
  // Without a tempo, a beat lasts half a second.
  const tick = (seconds: number) => seconds * 2 * TICKS;
  const moments = [
    ...notes.flatMap(({ key, velocity, start, end }) =>
      note(key, velocity, tick(start), tick(end)),
    ),
    ...pedal.flatMap(({ start, end }) => pedalAt(tick(start), tick(end))),
  ];
  const rank = ({ event }: (typeof moments)[number]) => ORDER.indexOf(event.type);
  return midiFile(
    TICKS,
    moments.sort((a, b) => a.tick - b.tick || rank(a) - rank(b)),
  );
}
