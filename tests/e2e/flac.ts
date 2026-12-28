import type { Note } from "./midi";

const PER_FRAME = 4096;

/** The same sound on every side, or one for the left and one for the right. From -1 to 1. */
export type Sides = Float32Array[];

/** Packs sound into a FLAC file with 16 bits, like the laptop does, but without making it smaller. */
export function writeFlac(sides: Sides, rate: number): Buffer {
  const [first = new Float32Array()] = sides;
  const frames = Array.from({ length: Math.ceil(first.length / PER_FRAME) }, (_, i) =>
    sides.map((side) => numbers(side.subarray(i * PER_FRAME, (i + 1) * PER_FRAME))),
  );
  return packFrames(frames, rate);
}

export type Frame = Buffer[];

/** The sound of one side during a frame, as whole numbers. */
export function numbers(sound: Float32Array): Buffer {
  const result = Buffer.alloc(sound.length * 2);
  for (const [i, value] of sound.entries()) {
    result.writeInt16BE(Math.round(Math.max(-1, Math.min(1, value)) * 32_767), i * 2);
  }
  return result;
}

/** Makes a file from frames. Long songs repeat some of them, which is much quicker. */
export function packFrames(frames: Frame[], rate: number): Buffer {
  const sides = frames[0]?.length ?? 1;
  const samples = frames.reduce((sum, [side]) => sum + (side?.length ?? 0) / 2, 0);
  const head = Buffer.alloc(42);
  head.write("fLaC", 0);
  head.writeUInt32BE(0x80000000 + 34, 4);
  head.writeUInt16BE(PER_FRAME, 8);
  head.writeUInt16BE(PER_FRAME, 10);
  head.writeUInt32BE(((rate << 12) | ((sides - 1) << 9) | (15 << 4)) >>> 0, 18);
  head.writeUInt32BE(samples, 22);
  return Buffer.concat([head, ...frames.map(packFrame)]);
}

function packFrame(sides: Frame, number: number): Buffer {
  const size = (sides[0]?.length ?? 0) / 2;
  const isWhole = size === PER_FRAME;
  const about = Buffer.from([
    ...[0xff, 0xf8, isWhole ? 0xc0 : 0x70, ((sides.length - 1) << 4) | 0x08],
    ...inUtf8(number),
    ...(isWhole ? [] : [(size - 1) >> 8, (size - 1) & 0xff]),
  ]);
  const packed = sides.flatMap((side) => {
    // Silence only takes a single number. Everything else is written out.
    const isSilent = side.every((byte) => byte === 0);
    return isSilent ? [Buffer.alloc(3)] : [Buffer.from([2]), side];
  });
  const frame = Buffer.concat([about, Buffer.from([checksum(about, 8, 0x07)]), ...packed]);
  const end = Buffer.alloc(2);
  end.writeUInt16BE(checksum(frame, 16, 0x8005));
  return Buffer.concat([frame, end]);
}

/** FLAC writes the number of a frame like a character. */
const inUtf8 = (number: number) => Buffer.from(String.fromCodePoint(number));

const tables = new Map<number, number[]>();
function checksum(data: Buffer, bits: number, pattern: number) {
  const [top, all] = [1 << (bits - 1), (1 << bits) - 1];
  let table = tables.get(bits);
  if (!table) {
    table = Array.from({ length: 256 }, (_, byte) => {
      let sum = byte << (bits - 8);
      for (let i = 0; i < 8; i++) {
        sum = (sum & top ? (sum << 1) ^ pattern : sum << 1) & all;
      }
      return sum;
    });
    tables.set(bits, table);
  }
  let sum = 0;
  for (const byte of data) {
    sum = ((sum << 8) & all) ^ (table[(sum >> (bits - 8)) ^ byte] ?? 0);
  }
  return sum;
}

/**
 * Plays notes on a music box, which has nothing to do with Armonic's own piano. The recording is
 * exactly known, so a test can find it again in what was heard.
 */
export function musicBox(notes: Pick<Note, "key" | "start">[], seconds: number, rate: number) {
  const sound = new Float32Array(Math.round(seconds * rate));
  for (const { key, start } of notes) {
    const pitch = 440 * 2 ** ((key - 69) / 12);
    const first = Math.ceil(start * rate);
    for (let i = first; i < Math.min(sound.length, first + rate); i++) {
      const time = i / rate - start;
      const wave =
        Math.sin(2 * Math.PI * pitch * time) + 0.3 * Math.sin(8 * Math.PI * pitch * time);
      // It begins within two milliseconds, and is over after a second.
      const volume = Math.min(1, time * 500) * Math.exp(-6 * time) * (1 - time);
      sound[i] = (sound[i] ?? 0) + 0.3 * volume * wave;
    }
  }
  return sound;
}

/** Clicks as short and high as those of a metronome, which begin at these times. */
export function metronome(starts: number[], seconds: number, rate: number) {
  const sound = new Float32Array(Math.round(seconds * rate));
  const [pitch, length] = [10_000, 0.012];
  for (const start of starts) {
    for (let i = Math.ceil(start * rate); i < (start + length) * rate; i++) {
      const time = i / rate - start;
      const volume = Math.min(1, time * 2000) * Math.cos((Math.PI / 2) * (time / length));
      sound[i] = 0.5 * volume * Math.sin(2 * Math.PI * pitch * time);
    }
  }
  return sound;
}

/** A recording without any sound, for tests that only listen to the MIDI piano. */
export const silentFlac = (seconds: number, rate = 44_100) =>
  writeFlac([new Float32Array(Math.round(seconds * rate))], rate);
