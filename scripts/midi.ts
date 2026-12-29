// Writes MIDI files, for the scripts that make songs and for the tests.
import {
  type MidiControllerEvent,
  type MidiNoteOffEvent,
  type MidiNoteOnEvent,
  type MidiSetTempoEvent,
  writeMidi,
} from "midi-file";

type Event = MidiControllerEvent | MidiNoteOffEvent | MidiNoteOnEvent | MidiSetTempoEvent;
type WithoutTime<T> = T extends Event ? Omit<T, "deltaTime"> : never;
/**
 * Something that happens at a moment. Moments are counted in ticks from the beginning, and may lie
 * between two of them. Only the file rounds them, so that nothing gets into the wrong order.
 */
export type Moment = { tick: number; event: WithoutTime<Event> };

const PEDAL = 64;

/** A key that's struck at one moment, and let go at another. */
export const note = (key: number, velocity: number, from: number, to: number): Moment[] => [
  { tick: from, event: { type: "noteOn", channel: 0, noteNumber: key, velocity } },
  { tick: to, event: { type: "noteOff", channel: 0, noteNumber: key, velocity: 0 } },
];

/** The pedal, which goes down at one moment, and up again at another. */
export const pedal = (from: number, to: number): Moment[] => [
  { tick: from, event: { type: "controller", channel: 0, controllerType: PEDAL, value: 127 } },
  { tick: to, event: { type: "controller", channel: 0, controllerType: PEDAL, value: 0 } },
];

/** A file with a single track. What happens at the same moment stays in the given order. */
export function midiFile(ticksPerBeat: number, moments: Moment[]): Buffer {
  let before = 0;
  const track = moments
    .toSorted((a, b) => a.tick - b.tick)
    .map(({ tick, event }) => {
      const deltaTime = Math.round(tick) - before;
      before += deltaTime;
      return { ...event, deltaTime };
    });
  const end = { type: "endOfTrack", deltaTime: 0 } as const;
  return Buffer.from(
    writeMidi({ header: { format: 0, numTracks: 1, ticksPerBeat }, tracks: [[...track, end]] }),
  );
}
