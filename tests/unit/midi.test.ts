import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Music, readMidi } from "~/music/midi";

const TICKS = 480;

/** A MIDI file with these tracks. Each event says how many ticks after the last one it happens. */
function midi(...tracks: [wait: number, ...data: number[]][][]): ArrayBuffer {
  const number = (value: number, bytes: number) =>
    Array.from({ length: bytes }, (_, i) => (value >> (8 * (bytes - 1 - i))) & 0xff);
  const wait = (ticks: number) => (ticks < 128 ? [ticks] : [(ticks >> 7) | 0x80, ticks & 0x7f]);
  const chunk = (name: string, data: number[]) => [
    ...Buffer.from(name),
    ...number(data.length, 4),
    ...data,
  ];
  return Uint8Array.from([
    ...chunk("MThd", [...number(1, 2), ...number(tracks.length, 2), ...number(TICKS, 2)]),
    ...tracks.flatMap((events) =>
      chunk(
        "MTrk",
        events.flatMap(([ticks, ...data]) => [...wait(ticks), ...data]),
      ),
    ),
  ]).buffer;
}
const [on, off, control] = [0x90, 0x80, 0xb0];
const PEDAL = 64;
/** Without a tempo, a quarter note lasts half a second. */
const HALF = TICKS;

describe("reading a MIDI file", () => {
  it("finds every note of a real one, with its touch, and the pedal", () => {
    const { buffer } = Uint8Array.from(readFileSync("tests/songs/known.mid"));
    const { notes, pedal } = readMidi(buffer);
    expect(notes).toHaveLength(62);
    expect(pedal).toHaveLength(4);
    // An F2 at the beginning, held for half a beat of 0.6 seconds. The pedal comes a little later.
    const [first] = notes.filter(({ key }) => key === 41);
    expect(first).toMatchObject({ velocity: 72, start: expect.closeTo(0.1, 1) });
    expect((first?.end ?? 0) - (first?.start ?? 0)).toBeCloseTo(0.3, 1);
    expect(pedal[0]?.start).toBeCloseTo(0.16, 2);
    expect(first?.silent).toBe(pedal[0]?.end);
  });

  it("understands the shortened form, in which a note ends with a touch of 0", () => {
    const { notes } = readMidi(
      midi([
        [0, on, 60, 80],
        [HALF, 60, 0],
        [0, 62, 90],
        [HALF, 62, 0],
      ]),
    );
    expect(notes).toEqual([
      { key: 60, velocity: 80, start: 0, end: 0.5, silent: 0.5 },
      { key: 62, velocity: 90, start: 0.5, end: 1, silent: 1 },
    ]);
  });

  it("puts several tracks together, and follows changes of the tempo", () => {
    const tempo = (secondsPerQuarter: number) => {
      const value = secondsPerQuarter * 1e6;
      return [0xff, 0x51, 3, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
    };
    const { notes } = readMidi(
      midi(
        [
          [0, ...tempo(1)],
          [TICKS, ...tempo(0.25)],
        ],
        [
          [0, on, 60, 80],
          [2 * TICKS, off, 60, 0],
        ],
      ),
    );
    expect(notes).toMatchObject([{ start: 0, end: 1.25 }]);
  });

  it("skips what it doesn't need, such as other instruments, names and the soft pedal", () => {
    const { notes, pedal } = readMidi(
      midi([
        [0, 0xc0, 0],
        [0, 0xff, 3, 2, 65, 66],
        [0, 0xf0, 1, 0xf7],
        [0, control, 67, 127],
        [0, on, 60, 80],
        [HALF, off, 60, 0],
      ]),
    );
    expect(pedal).toEqual([]);
    expect(notes).toMatchObject([{ key: 60, start: 0, end: 0.5 }]);
  });

  it("says so if it isn't one", () => {
    const text = Uint8Array.from(Buffer.from("Milk, eggs and some flour"));
    expect(() => readMidi(text.buffer)).toThrow("isn't a MIDI file");
    expect(() => readMidi(new ArrayBuffer(3))).toThrow("isn't a MIDI file");
  });
});

describe("the pedal", () => {
  const ringing = ({ notes }: Music) => notes.map(({ end, silent }) => [end, silent]);

  it("lets notes ring that are let go while it's down, until it goes up", () => {
    const music = readMidi(
      midi([
        [0, on, 60, 80],
        [HALF, control, PEDAL, 127],
        [HALF, off, 60, 0],
        [HALF, control, PEDAL, 0],
        [HALF, on, 62, 80],
        [HALF, off, 62, 0],
      ]),
    );
    expect(music.pedal).toEqual([{ start: 0.5, end: 1.5 }]);
    expect(ringing(music)).toEqual([
      [1, 1.5],
      [2.5, 2.5],
    ]);
  });

  it("doesn't matter for a key that's held until after it went up", () => {
    const music = readMidi(
      midi([
        [0, control, PEDAL, 127],
        [0, on, 60, 80],
        [HALF, control, PEDAL, 0],
        [HALF, off, 60, 0],
      ]),
    );
    expect(ringing(music)).toEqual([[1, 1]]);
  });

  it("only counts as down from half way", () => {
    const { pedal } = readMidi(
      midi([
        [0, control, PEDAL, 40],
        [HALF, control, PEDAL, 64],
        [HALF, control, PEDAL, 100],
        [HALF, control, PEDAL, 63],
      ]),
    );
    expect(pedal).toEqual([{ start: 0.5, end: 1.5 }]);
  });

  it("can't make a string ring that's struck again", () => {
    const music = readMidi(
      midi([
        [0, control, PEDAL, 127],
        [0, on, 60, 80],
        [HALF, off, 60, 0],
        [HALF, on, 60, 90],
        [HALF, off, 60, 0],
        [HALF, control, PEDAL, 0],
      ]),
    );
    expect(ringing(music)).toEqual([
      [0.5, 1],
      [1.5, 2],
    ]);
  });
});

describe("an incomplete file", () => {
  it("ends every note that nobody let go, and the pedal", () => {
    const { notes, pedal } = readMidi(
      midi([
        [0, on, 60, 80],
        [0, control, PEDAL, 127],
        [HALF, on, 60, 90],
        [HALF, on, 62, 90],
      ]),
    );
    expect(notes.map(({ start, end, silent }) => [start, end, silent])).toEqual([
      [0, 0.5, 0.5],
      [0.5, 1, 1],
      [1, 1, 1],
    ]);
    expect(pedal).toEqual([{ start: 0, end: 1 }]);
  });
});
