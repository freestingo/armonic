import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aboutPieces, cutPiece } from "~/server/flac";
import { type Frame, packFrames, writeFlac } from "../e2e/flac";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "armonic-flac-"));
});
afterAll(() => rm(folder, { recursive: true }));

/** Cuts a whole file into pieces. */
async function cutAll(content: Buffer) {
  const path = join(folder, "song.flac");
  await writeFile(path, content);
  const file = await open(path);
  try {
    const about = await aboutPieces(file);
    const count = Math.ceil(about.samples / about.perPiece);
    // In any order, because people jump around.
    const pieces: (Buffer | undefined)[] = [];
    for (const piece of Array.from({ length: count }, (_, i) => i).reverse()) {
      pieces[piece] = await cutPiece(file, piece);
    }
    return { about, pieces, after: await cutPiece(file, count) };
  } finally {
    await file.close();
  }
}

/** Every number of a file from the test's own writer, which doesn't make anything smaller. */
function numbersIn(flac: Buffer): number[] {
  const samples = flac.readUInt32BE(22);
  const result: number[] = [];
  for (let at = 42; result.length < samples; ) {
    const isWhole = flac.readUInt8(at + 2) === 0xc0;
    const size = Math.min(4096, samples - result.length);
    expect(flac.readUInt16BE(at), "the beginning of a frame").toBe(0xfff8);
    // The number of the frame is one byte in a piece, and up to three in a long file.
    const first = flac.readUInt8(at + 4);
    const bytes = first < 0x80 ? 1 : first < 0xe0 ? 2 : 3;
    at += 4 + bytes + (isWhole ? 0 : 2) + 1;
    const isSilent = flac.readUInt8(at) === 0;
    for (let i = 0; i < size; i++) {
      result.push(flac.readInt16BE(at + 1 + (isSilent ? 0 : i * 2)));
    }
    at += 1 + (isSilent ? 2 : size * 2) + 2;
  }
  return result;
}
const noise = (length: number, seed = 1) => {
  let state = seed;
  return Float32Array.from({ length }, () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 1_073_741_824 - 1;
  });
};

describe("cutting a FLAC file into pieces", () => {
  it("loses nothing and adds nothing, also in the last piece, which is shorter", async () => {
    const whole = writeFlac([noise(300_000)], 44_100);
    const { about, pieces, after } = await cutAll(whole);
    expect(about).toEqual({ rate: 44_100, samples: 300_000, perPiece: 32 * 4096 });
    expect(pieces).toHaveLength(3);
    expect(after).toBeUndefined();
    const found = pieces.flatMap((piece) => numbersIn(piece ?? Buffer.alloc(0)));
    expect(found).toEqual(numbersIn(whole));
  });

  it("makes files that say the right things about themselves", async () => {
    const { pieces } = await cutAll(writeFlac([noise(300_000), noise(300_000, 2)], 48_000));
    const last = pieces.at(-1) ?? Buffer.alloc(0);
    expect(last.toString("latin1", 0, 4)).toBe("fLaC");
    // The only block with facts, and the last one
    expect([...last.subarray(4, 8)]).toEqual([0x80, 0, 0, 34]);
    expect(last.readUInt32BE(18) >>> 12).toBe(48_000);
    expect(last.readUInt32BE(22)).toBe(300_000 - 2 * 32 * 4096);
    // Its frames count from 0 again. Some browsers may not open it otherwise.
    expect([...last.subarray(42, 47)]).toEqual([0xff, 0xf8, 0xc0, 0x18, 0]);
  });

  // Making a song of ten minutes takes a while on a busy computer.
  it("finds every place in a long song, however uneven its parts are", async () => {
    // Ten minutes: mostly silence, which takes no space, with short and very loud parts.
    const loud = Buffer.from(Array.from({ length: 8192 }, (_, i) => (i * 7919) % 251));
    const silent = Buffer.alloc(8192);
    const frames = Array.from({ length: 6460 }, (_, i): Frame => {
      const isLoud = i < 100 || (i > 5000 && i < 5400) || i % 97 === 0;
      return [isLoud ? loud : silent];
    });
    const whole = packFrames(frames, 44_100);
    const { pieces } = await cutAll(whole);
    expect(pieces).toHaveLength(202);
    for (const [i, piece = Buffer.alloc(0)] of pieces.entries()) {
      const expected = packFrames(frames.slice(i * 32, (i + 1) * 32), 44_100);
      expect(piece.subarray(42).equals(expected.subarray(42)), `piece ${i}`).toBe(true);
    }
  }, 20_000);

  it("isn't fooled by sound that looks like the beginning of a frame", async () => {
    const trap = Buffer.alloc(8192);
    // The beginning of frame 40, with its own checksum, in the middle of frame 20
    const frames = Array.from(
      { length: 64 },
      (): Frame => [Buffer.from(noise(4096).buffer, 0, 8192)],
    );
    const real = packFrames(frames, 44_100);
    const start = real.indexOf(Buffer.from([0xff, 0xf8, 0xc0, 0x08, 40]));
    real.copy(trap, 4001, start, start + 6);
    frames[20] = [trap];
    frames[39] = [trap];
    const { pieces } = await cutAll(packFrames(frames, 44_100));
    for (const [i, piece = Buffer.alloc(0)] of pieces.entries()) {
      const expected = packFrames(frames.slice(i * 32, (i + 1) * 32), 44_100);
      expect(piece.subarray(42).equals(expected.subarray(42)), `piece ${i}`).toBe(true);
    }
  });

  it("finds a piece even when the first header it sees belongs to the sound", async () => {
    const silent = Buffer.alloc(8192);
    const loud = Buffer.alloc(8192, 1);
    const frames = Array.from({ length: 64 }, (_, i): Frame => [i < 33 ? silent : loud]);
    // Silence takes so little space that the first look for frame 32 starts inside frame 44.
    // Put a copy of frame 9's header there, including its checksum, before the next real header.
    const real = packFrames(frames, 44_100);
    const start = real.indexOf(Buffer.from([0xff, 0xf8, 0xc0, 0x08, 9]));
    const trap = Buffer.from(loud);
    real.copy(trap, 5000, start, start + 6);
    frames[44] = [trap];

    const { pieces } = await cutAll(packFrames(frames, 44_100));
    expect(pieces[1]?.equals(packFrames(frames.slice(32), 44_100))).toBe(true);
  });

  it("finds a piece made of just the last frame, with no next header to look for", async () => {
    const sound = noise(32 * 4096 + 250);
    const { pieces } = await cutAll(writeFlac([sound], 44_100));
    expect(pieces[1]?.equals(writeFlac([sound.subarray(32 * 4096)], 44_100))).toBe(true);
  });

  it("works with files from other programs too, which pack them tightly", async () => {
    const whole = await readFile("tests/songs/known-mix.flac");
    const { about, pieces } = await cutAll(whole);
    expect(about).toEqual({ rate: 44_100, samples: 441_000, perPiece: 32 * 4096 });
    // Nearly all of it is the packed sound, which stays as it was.
    const size = pieces.reduce((sum, piece) => sum + (piece?.length ?? 0), 0);
    expect(Math.abs(size - whole.length)).toBeLessThan(10_000);
  });

  it("gives up on a file with a large hole, instead of looking for it forever", async () => {
    const whole = writeFlac([noise(1_500_000)], 44_100);
    whole.fill(0, 1_000_000, 2_000_000);
    const path = join(folder, "hole.flac");
    await writeFile(path, whole);
    const file = await open(path);
    for (const piece of [3, 4, 5, 6, 7]) {
      await expect(cutPiece(file, piece), `piece ${piece}`).rejects.toThrow("damaged");
    }
    // What comes before and after the hole can still be played.
    expect(await cutPiece(file, 2)).toBeInstanceOf(Buffer);
    expect(await cutPiece(file, 9)).toBeInstanceOf(Buffer);
    await file.close();
  });

  it("refuses a file that's damaged or something else, instead of playing nonsense", async () => {
    const whole = writeFlac([noise(200_000)], 44_100);
    whole.fill(0x55, 100_000, 100_010);
    await expect(cutAll(whole)).rejects.toThrow("damaged");
    await expect(cutAll(Buffer.from("MThd, but not a recording"))).rejects.toThrow("isn't a FLAC");
    await expect(cutAll(Buffer.alloc(0))).rejects.toThrow("isn't a FLAC");
  });
});
