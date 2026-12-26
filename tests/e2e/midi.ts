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
