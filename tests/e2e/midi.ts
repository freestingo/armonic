import { KEYS } from "~/piano/keys";

/** All times are in seconds. The velocity says how hard the key was struck, from 1 to 127. */
export type Note = { key: number; velocity: number; start: number; end: number };
export type Stretch = { start: number; end: number };
export type Music = {
  notes: Note[];
  /** While the pedal was down. */
  pedal: Stretch[];
};

/** Reads the notes and the pedal of a MIDI file. */
export function readMidi(file: Buffer): Music {
  const ticksPerQuarter = file.readUInt16BE(12);
  if (file.toString("latin1", 0, 4) !== "MThd" || ticksPerQuarter >= 0x8000) {
    throw new Error("This isn't a MIDI file with quarter notes");
  }
  const events: { tick: number; data: number[] }[] = [];
  for (let at = 14; at < file.length; at += 8 + file.readUInt32BE(at + 4)) {
    events.push(...readTrack(file.subarray(at + 8, at + 8 + file.readUInt32BE(at + 4))));
  }
  events.sort((a, b) => a.tick - b.tick);

  const music: Music = { notes: [], pedal: [] };
  const sounding = new Map<number, Note>();
  let pressed: Stretch | undefined;
  let [time, lastTick, secondsPerQuarter] = [0, 0, 0.5];
  for (const { tick, data } of events) {
    time += ((tick - lastTick) / ticksPerQuarter) * secondsPerQuarter;
    lastTick = tick;
    const [status = 0, key = 0, value = 0] = data;
    const kind = status >> 4;
    if (status === 0xff && key === 0x51) {
      secondsPerQuarter = data.slice(2).reduce((sum, byte) => sum * 256 + byte, 0) / 1e6;
    } else if (kind === 0x9 && value > 0) {
      const note = { key, velocity: value, start: time, end: time };
      sounding.set(key, note);
      music.notes.push(note);
    } else if (kind === 0x9 || kind === 0x8) {
      const note = sounding.get(key);
      sounding.delete(key);
      if (note) {
        note.end = time;
      }
    } else if (kind === 0xb && key === 64) {
      if (value >= 64 && !pressed) {
        pressed = { start: time, end: time };
        music.pedal.push(pressed);
      } else if (value < 64 && pressed) {
        pressed.end = time;
        pressed = undefined;
      }
    }
  }
  return music;
}

function readTrack(track: Buffer) {
  const events: { tick: number; data: number[] }[] = [];
  let [at, tick, status] = [0, 0, 0];
  /** Long numbers come in pieces of seven bits. */
  const number = () => {
    let value = 0;
    for (;;) {
      const byte = track[at++] ?? 0;
      value = value * 128 + (byte & 0x7f);
      if (byte < 0x80) {
        return value;
      }
    }
  };
  while (at < track.length) {
    tick += number();
    // If the status is the same as before, files may leave it out.
    if ((track[at] ?? 0) >= 0x80) {
      status = track[at++] ?? 0;
    }
    const type = status === 0xff ? [track[at++] ?? 0] : [];
    const isShort = [0xc, 0xd].includes(status >> 4);
    const length = status >= 0xf0 ? number() : isShort ? 1 : 2;
    events.push({ tick, data: [status, ...type, ...track.subarray(at, at + length)] });
    at += length;
  }
  return events;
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

/** Makes the MIDI file that the laptop would hand in for this music. */
export function writeMidi({ notes, pedal }: Music): Buffer {
  const events = [
    ...notes.flatMap(({ key, velocity, start, end }) => [
      { at: start, data: [0x90, key, velocity] },
      { at: end, data: [0x80, key, 0] },
    ]),
    ...pedal.flatMap(({ start, end }) => [
      { at: start, data: [0xb0, 64, 127] },
      { at: end, data: [0xb0, 64, 0] },
    ]),
  ].sort((a, b) => a.at - b.at || (a.data[0] ?? 0) - (b.data[0] ?? 0));
  const track: number[] = [];
  let before = 0;
  for (const { at, data } of events) {
    // Without a tempo, a quarter note lasts half a second.
    const tick = Math.round(at * 2 * TICKS);
    track.push(...inPieces(tick - before), ...data);
    before = tick;
  }
  track.push(0, 0xff, 0x2f, 0);
  const head = Buffer.alloc(22);
  head.write("MThd", 0);
  head.writeUInt32BE(6, 4);
  head.writeUInt16BE(1, 10);
  head.writeUInt16BE(TICKS, 12);
  head.write("MTrk", 14);
  head.writeUInt32BE(track.length, 18);
  return Buffer.concat([head, Buffer.from(track)]);
}

const TICKS = 960;

/** The reverse of `number` above. */
function inPieces(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) {
    bytes.unshift((rest & 0x7f) | 0x80);
  }
  return bytes;
}
