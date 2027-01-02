import type { FileHandle } from "node:fs/promises";
import type { Recorded } from "~/audio/recording";

type Flac = {
  /** Samples per second, for each channel. */
  rate: number;
  /** How many samples each channel has. */
  samples: number;
  /** How many of them are in a frame, the unit in which these files are packed. */
  perFrame: number;
  /** In bytes. */
  size: number;
  /** The block with these facts, which every piece needs too. */
  info: Buffer;
  /** Where the first frame begins. */
  start: number;
};
type Frame = { number: number; at: number };

/**
 * A piece has this many frames. With the laptop's files, that's about three seconds. Browsers keep
 * the pieces for a year. So if this ever changes, their address has to change too.
 */
const FRAMES = 32;
/** Has room for two whole frames, even if their sound can't be packed at all. */
const WINDOW = 1 << 16;
/** Looking for a frame never takes longer than this, unless the file is damaged. */
const MOST_LOOKS = 60;
const INFO_SIZE = 34;

/** What there is to know about a recording before its pieces arrive. */
export async function aboutPieces(file: FileHandle): Promise<Recorded> {
  const { rate, samples, perFrame } = await openFlac(file);
  return { rate, samples, perPiece: FRAMES * perFrame };
}

/** Reads what the file says about itself. */
async function openFlac(file: FileHandle): Promise<Flac> {
  const { size } = await file.stat();
  const head = await read(file, 0, 8 + INFO_SIZE);
  const info = head.subarray(8);
  const perFrame = head.length === 8 + INFO_SIZE ? info.readUInt16BE(0) : 0;
  if (head.toString("latin1", 0, 4) !== "fLaC" || !perFrame || perFrame !== info.readUInt16BE(2)) {
    throw new Error("This isn't a FLAC file that Armonic can cut into pieces");
  }
  let start = 4;
  for (let isLast = false; !isLast; ) {
    const block = await read(file, start, 4);
    isLast = block.length < 4 || (block[0] ?? 0) >= 0x80;
    start += 4 + (block.length < 4 ? 0 : block.readUIntBE(1, 3));
  }
  const rate = info.readUInt32BE(10) >>> 12;
  const samples = ((info[13] ?? 0) & 0x0f) * 2 ** 32 + info.readUInt32BE(14);
  return { rate, samples, perFrame, size, info, start };
}

/**
 * Cuts out a piece, as a complete FLAC file of its own. Browsers then open it like any other, and
 * get exactly the same numbers as from the whole file. Returns nothing after the last piece.
 * ffmpeg could do this too. But then the server would need it only for that, and would have to
 * start it for every piece.
 */
export async function cutPiece(file: FileHandle, piece: number): Promise<Buffer | undefined> {
  const flac = await openFlac(file);
  const total = Math.ceil(flac.samples / flac.perFrame);
  const first = piece * FRAMES;
  const count = Math.min(FRAMES, total - first);
  if (count <= 0) {
    return undefined;
  }
  let next = await findFrame(file, flac, first, total);
  const frames: Buffer[] = [];
  let data: Buffer = Buffer.alloc(0);
  while (frames.length < count) {
    if (data.length < WINDOW && next < flac.size) {
      const more = await read(file, next, WINDOW * 4);
      data = Buffer.concat([data, more]);
      next += more.length;
    }
    const last = next === flac.size && data.length <= WINDOW ? total - 1 : undefined;
    const frame = frameAt(data.subarray(0, WINDOW), 0, last);
    if (frame?.number !== first + frames.length) {
      throw new Error(`Frame ${first + frames.length} of this FLAC file is damaged`);
    }
    frames.push(renumber(data.subarray(0, frame.end), frames.length));
    data = data.subarray(frame.end);
  }

  const info = Buffer.from(flac.info);
  // The sizes of the smallest and the largest frame, and the checksum of the sound: unknown.
  info.fill(0, 4, 10).fill(0, 18);
  const samples = Math.min(count * flac.perFrame, flac.samples - first * flac.perFrame);
  info.writeUInt32BE(samples, 14);
  info[13] = (info[13] ?? 0) & 0xf0;
  const head = Buffer.from([...Buffer.from("fLaC"), 0x80, 0, 0, INFO_SIZE]);
  return Buffer.concat([head, info, ...frames]);
}

/**
 * Finds where a frame begins. Loud parts take more space than soft ones, so nobody can calculate
 * it. But every frame has a number, so a few looks into the file are enough.
 */
async function findFrame(file: FileHandle, flac: Flac, wanted: number, total: number) {
  let below: Frame = { number: 0, at: flac.start };
  let above: Frame = { number: total, at: flac.size };
  for (let look = 0; below.number < wanted; look++) {
    if (look === MOST_LOOKS) {
      throw new Error(`Frame ${wanted} of this FLAC file is missing, so the file is damaged`);
    }
    // It's probably about there. If that's far off every time, halving always gets there.
    const share = look % 3 === 2 ? 0.5 : (wanted - below.number) / (above.number - below.number);
    const guess = below.at + (above.at - below.at) * share - WINDOW / 2;
    const at = Math.max(below.at, Math.floor(guess));
    const data = await read(file, at, WINDOW);
    const last = at + data.length === flac.size ? total - 1 : undefined;
    // A header with a good checksum can occur in the sound. Trust only whole frames here too,
    // or a false frame number can put the one we want outside the search.
    for (let i = 0; i < data.length; ) {
      const frame = frameAt(data, i, last);
      if (!frame) {
        i++;
        continue;
      }
      const { number } = frame;
      const start = at + i;
      i = frame.end;
      if (number <= below.number || number >= above.number) {
        continue;
      }
      if (number > wanted) {
        above = { number, at: start };
        break;
      }
      below = { number, at: start };
    }
  }
  return below.at;
}

/** The number in a frame header with a valid checksum, if there is one here. */
function numberOfFrame(data: Buffer, at: number): number | undefined {
  if (data[at] !== 0xff || data[at + 1] !== 0xf8) {
    return undefined;
  }
  const { number, size } = readHeader(data, at);
  const isWhole = at + size < data.length;
  return isWhole && checksum8(data, at, at + size) === data[at + size] ? number : undefined;
}

/** The number of a frame, and how long its header is without the checksum at its end. */
function readHeader(data: Buffer, at: number) {
  const first = data[at + 4] ?? 0;
  // Like a character in UTF-8: the first byte says how many follow, with six bits each.
  const more = first < 0x80 ? 0 : Math.max(1, Math.clz32(~(first << 24)) - 1);
  let number = more === 0 ? first : first & (0x3f >> more);
  for (let i = 1; i <= more; i++) {
    number = number * 64 + ((data[at + 4 + i] ?? 0) & 0x3f);
  }
  const [length, rate] = [(data[at + 2] ?? 0) >> 4, (data[at + 2] ?? 0) & 0x0f];
  const forLength = length === 6 ? 1 : length === 7 ? 2 : 0;
  const forRate = rate === 12 ? 1 : rate === 13 || rate === 14 ? 2 : 0;
  return { number, afterNumber: 5 + more, size: 5 + more + forLength + forRate };
}

/**
 * A whole frame ends where the next one begins, and has its own checksum. Only when the read
 * reaches the end of the file can the last frame end there without another header after it.
 */
function frameAt(data: Buffer, at: number, last: number | undefined) {
  const number = numberOfFrame(data, at);
  if (number === undefined) {
    return undefined;
  }
  let sum = 0;
  let next = at;
  const endsAt = (end: number) => {
    for (; next < end - 2; next++) {
      sum = add16(sum, data[next] ?? 0);
    }
    return sum === data.readUInt16BE(end - 2);
  };
  if (number === last) {
    return endsAt(data.length) ? { number, end: data.length } : undefined;
  }
  for (let end = at + 8; end < data.length; end++) {
    if (numberOfFrame(data, end) === number + 1 && endsAt(end)) {
      return { number, end };
    }
  }
  return undefined;
}

/** The same frame with another number, and the checksums that belong to it. */
function renumber(frame: Buffer, number: number): Buffer {
  const { afterNumber, size } = readHeader(frame, 0);
  // Up to 127, a number is a single byte.
  const head = Buffer.from([...frame.subarray(0, 4), number, ...frame.subarray(afterNumber, size)]);
  const sound = frame.subarray(size + 1, frame.length - 2);
  const result = Buffer.concat([head, Buffer.alloc(1), sound, Buffer.alloc(2)]);
  result[head.length] = checksum8(result, 0, head.length);
  const end = result.length - 2;
  let sum = 0;
  for (let i = 0; i < end; i++) {
    sum = add16(sum, result[i] ?? 0);
  }
  result.writeUInt16BE(sum, end);
  return result;
}

/** What each byte does to a checksum with this many bits. FLAC uses one with 8 and one with 16. */
function tableFor(bits: number, pattern: number) {
  const [top, all] = [1 << (bits - 1), (1 << bits) - 1];
  return Uint16Array.from({ length: 256 }, (_, byte) => {
    let sum = byte << (bits - 8);
    for (let i = 0; i < 8; i++) {
      sum = (sum & top ? (sum << 1) ^ pattern : sum << 1) & all;
    }
    return sum;
  });
}
const TABLE_8 = tableFor(8, 0x07);
const TABLE_16 = tableFor(16, 0x8005);

function checksum8(data: Buffer, from: number, to: number) {
  let sum = 0;
  for (let i = from; i < to; i++) {
    sum = TABLE_8[sum ^ (data[i] ?? 0)] ?? 0;
  }
  return sum;
}
const add16 = (sum: number, byte: number) =>
  ((sum << 8) & 0xffff) ^ (TABLE_16[(sum >> 8) ^ byte] ?? 0);

/** Fewer bytes come back only at the end of the file. */
async function read(file: FileHandle, at: number, length: number): Promise<Buffer> {
  const data = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await file.read(data, filled, length - filled, at + filled);
    if (bytesRead === 0) {
      break;
    }
    filled += bytesRead;
  }
  return data.subarray(0, filled);
}
