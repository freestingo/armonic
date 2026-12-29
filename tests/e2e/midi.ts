import { midiFile, note, pedal as pedalAt } from "../../scripts/midi";
import { type Music as Heard, readMidi as read } from "../../src/music/midi";
import { KEYS } from "../../src/piano/keys";

/** Like in the app, but a test doesn't have to say how long a note rings because of the pedal. */
export type Note = Omit<Heard["notes"][number], "silent">;
export type Stretch = Heard["pedal"][number];
export type Music = { notes: Note[]; pedal: Stretch[] };

/** Reads the notes and the pedal of a MIDI file, like the app does. */
export function readMidi(file: Buffer): Music {
  const { notes, pedal } = read(Uint8Array.from(file).buffer);
  return { notes: notes.map(({ silent: _, ...note }) => note), pedal };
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
