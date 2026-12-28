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

type Event = { tick: number; data: Uint8Array };

const [NOTE_OFF, NOTE_ON, CONTROLLER, TEMPO] = [0x8, 0x9, 0xb, 0x51];
const PEDAL = 64;

/** Reads the notes and the pedal of a MIDI file. */
export function readMidi(file: ArrayBuffer): Music {
  const { events, ticksPerQuarter } = readEvents(new Uint8Array(file));
  const music: Music = { notes: [], pedal: [] };
  const held = new Map<number, Note>();
  /** Notes whose keys were let go while the pedal is down. */
  const ringing = new Map<number, Note>();
  let pedal: Music["pedal"][number] | undefined;
  let [time, lastTick, secondsPerQuarter] = [0, 0, 0.5];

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

  for (const { tick, data } of events) {
    time += ((tick - lastTick) / ticksPerQuarter) * secondsPerQuarter;
    lastTick = tick;
    const [status = 0, first = 0, second = 0] = data;
    const kind = status >> 4;
    if (status === 0xff && first === TEMPO) {
      secondsPerQuarter = data.slice(2).reduce((sum, byte) => sum * 256 + byte, 0) / 1e6;
    } else if (kind === NOTE_ON && second > 0) {
      // Striking a string again ends what it played before.
      letGo(first);
      damp(first);
      const note = { key: first, velocity: second, start: time, end: time, silent: time };
      held.set(first, note);
      music.notes.push(note);
    } else if (kind === NOTE_ON || kind === NOTE_OFF) {
      letGo(first);
    } else if (kind === CONTROLLER && first === PEDAL) {
      if (second < 64) {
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

/** Everything that happens in the file, in the right order. */
function readEvents(file: Uint8Array) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const isMidi = file.length >= 14 && view.getUint32(0) === 0x4d546864; // "MThd"
  const ticksPerQuarter = isMidi ? view.getUint16(12) : 0;
  if (ticksPerQuarter === 0 || ticksPerQuarter >= 0x8000) {
    throw new Error("This isn't a MIDI file that Armonic can read");
  }
  const events: Event[] = [];
  let at = 14;
  while (at + 8 <= file.length) {
    const end = at + 8 + view.getUint32(at + 4);
    events.push(...readTrack(file.subarray(at + 8, end)));
    at = end;
  }
  return { events: events.sort((a, b) => a.tick - b.tick), ticksPerQuarter };
}

function readTrack(track: Uint8Array): Event[] {
  const events: Event[] = [];
  let [at, tick, status] = [0, 0, 0];
  /** Long numbers come in pieces of seven bits. */
  const number = () => {
    let value = 0;
    let byte: number;
    do {
      byte = track[at++] ?? 0;
      value = value * 128 + (byte & 0x7f);
    } while (byte >= 0x80);
    return value;
  };
  while (at < track.length) {
    tick += number();
    // If the status is the same as before, files may leave it out.
    if ((track[at] ?? 0) >= 0x80) {
      status = track[at++] ?? 0;
    }
    const type = status === 0xff ? [track[at++] ?? 0] : [];
    const hasOneByte = status >> 4 === 0xc || status >> 4 === 0xd;
    const length = status >= 0xf0 ? number() : hasOneByte ? 1 : 2;
    events.push({ tick, data: Uint8Array.of(status, ...type, ...track.subarray(at, at + length)) });
    at += length;
  }
  return events;
}
