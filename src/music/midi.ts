import { type MidiData, parseMidi } from "midi-file";

/** All times are in seconds from the beginning of the song. */
export type Note = {
  /** The key, as MIDI counts them: 60 is C4. */
  key: number;
  /** How hard it was struck, from 1 to 127. */
  velocity: number;
  start: number;
  /** When the key was let go. */
  end: number;
  /** When its string falls silent. While the pedal is down, that's later than the end. */
  silent: number;
};
export type Music = {
  /** In the order in which they begin. */
  notes: Note[];
  /** While the pedal is down. */
  pedal: { start: number; end: number }[];
};

const PEDAL = 64;

/** Reads the notes and the pedal of a MIDI file. */
export function readMidi(file: ArrayBuffer): Music {
  const { events, ticksPerBeat } = readEvents(file);
  const music: Music = { notes: [], pedal: [] };
  const held = new Map<number, Note>();
  /** Notes whose keys were let go while the pedal is down. */
  const ringing = new Map<number, Note>();
  let pedal: Music["pedal"][number] | undefined;
  let [time, lastTick, secondsPerBeat] = [0, 0, 0.5];

  const letGo = (key: number) => {
    const note = held.get(key);
    held.delete(key);
    if (note) {
      note.end = note.silent = time;
      if (pedal) {
        ringing.set(key, note);
      }
    }
  };
  const damp = (key: number) => {
    const note = ringing.get(key);
    ringing.delete(key);
    if (note) {
      note.silent = time;
    }
  };
  const liftPedal = () => {
    if (pedal) {
      pedal.end = time;
      pedal = undefined;
      [...ringing.keys()].forEach(damp);
    }
  };

  for (const { tick, event } of events) {
    time += ((tick - lastTick) / ticksPerBeat) * secondsPerBeat;
    lastTick = tick;
    if (event.type === "setTempo") {
      secondsPerBeat = event.microsecondsPerBeat / 1e6;
    } else if (event.type === "noteOn") {
      const { noteNumber: key, velocity } = event;
      // Striking a string again ends what it played before.
      letGo(key);
      damp(key);
      const note = { key, velocity, start: time, end: time, silent: time };
      held.set(key, note);
      music.notes.push(note);
    } else if (event.type === "noteOff") {
      letGo(event.noteNumber);
    } else if (event.type === "controller" && event.controllerType === PEDAL) {
      if (event.value < 64) {
        liftPedal();
      } else if (!pedal) {
        pedal = { start: time, end: time };
        music.pedal.push(pedal);
      }
    }
  }
  // Whatever nobody has ended goes on until the end of the file.
  [...held.keys()].forEach(letGo);
  liftPedal();
  return music;
}

/** Everything that happens in the file, in the right order, whatever track it's in. */
function readEvents(file: ArrayBuffer) {
  const { header, tracks } = open(file);
  const { ticksPerBeat } = header;
  if (!ticksPerBeat) {
    throw new Error(
      "This isn't a MIDI file that Armonic can read, because it doesn't count in beats",
    );
  }
  const events = tracks.flatMap((track) => {
    let tick = 0;
    return track.map((event) => {
      tick += event.deltaTime;
      return { tick, event };
    });
  });
  return { events: events.sort((a, b) => a.tick - b.tick), ticksPerBeat };
}

function open(file: ArrayBuffer): MidiData {
  try {
    return parseMidi(new Uint8Array(file));
  } catch (cause) {
    throw new Error("This isn't a MIDI file that Armonic can read", { cause });
  }
}
