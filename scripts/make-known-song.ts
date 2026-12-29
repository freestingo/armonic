// Makes ten seconds of music whose notes are known, to measure how well the real models do.
// It was written for this purpose, so nobody else has a right to it.
//
//   node scripts/make-known-song.ts
//
// The piano is played with Armonic's own recordings. The drums, the bass and the strings are
// made from scratch. It needs ffmpeg, and only has to run again to change the song.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const OUTPUT = "tests/songs";
const RATE = 44100;
const SECONDS = 10;
const BEAT = 0.6;
const START = 0.1;
const TICKS = 480;
/** How strongly the free strings hum along. Three times as much sounds like extra notes. */
const HUM = 0.004;

/** Two samples for each moment, one for each side. */
type Track = Float32Array<ArrayBuffer>;
/** The volume or the shape of a sound, so many seconds after its beginning. */
type Wave = (time: number) => number;

/** Names of keys, such as "F4 A4", at a beat. The velocity says how hard they're struck (1 to 127). */
type Chord = [beat: number, names: string, beats: number, velocity: number];
/** What the hands play. */
const PIANO: Chord[] = [
  // Fmaj9, with the pedal
  [0, "F2", 0.5, 72],
  [0.5, "C3", 0.5, 50],
  [1, "E3", 0.5, 46],
  [1.5, "A3", 0.5, 52],
  [0, "C5", 0.9, 88],
  [1, "G5", 0.9, 97],
  [2, "E5", 0.45, 84],
  [2.5, "D5", 0.45, 68],
  [2, "G3 C4", 0.9, 44],
  [3, "C5", 0.45, 78],
  [3.5, "A4", 0.45, 62],
  // Em7 and A7, with the pedal
  [4, "E2", 0.5, 70],
  [4.5, "B2", 0.5, 48],
  [5, "G3 D4", 0.9, 42],
  [4, "B4", 0.45, 90],
  [4.5, "D5", 0.45, 74],
  [5, "E5", 0.45, 86],
  [5.5, "G5", 0.45, 93],
  [6, "A2", 0.9, 76],
  [6, "G3 C#4", 0.9, 50],
  [6, "F5", 0.45, 100],
  [6.5, "E5", 0.45, 80],
  [7, "C#5", 0.45, 72],
  [7.5, "A4", 0.4, 58],
  // Dm9, dry and rhythmic
  [8, "D2", 0.4, 94],
  [8.75, "D3", 0.2, 70],
  [9.5, "A2", 0.3, 78],
  [10.5, "D3", 0.3, 66],
  [8.5, "F4 A4 C5 E5", 0.3, 101],
  [9.25, "F4 A4 C5 E5", 0.2, 82],
  [10, "E5", 0.2, 56],
  [10.25, "E5", 0.2, 70],
  [10.5, "E5", 0.2, 84],
  [10.75, "E5", 0.2, 98],
  [11, "D5", 0.4, 80],
  [11.5, "C5", 0.4, 64],
  // G13 with a run that gets louder, and Cmaj9 to end, with the pedal
  [12, "G2", 0.9, 82],
  [12.5, "F3 B3", 0.9, 54],
  ...["E5", "F5", "G5", "A5", "B5", "C6", "D6", "E6"].map(
    (key, i): Chord => [12 + i / 4, key, 0.22, 48 + i * 8],
  ),
  [14, "C2 G2", 1.3, 95],
  [14, "E4 B4 D5", 1.3, 85],
  [14, "G5", 1.3, 104],
];
/** From when to when the pedal is down, in beats. */
const PEDAL: [down: number, up: number][] = [
  [0.1, 3.9],
  [4.1, 5.9],
  [6.1, 7.9],
  [14.1, 15.5],
];

const recorded: Record<string, number[]> = JSON.parse(
  readFileSync("src/piano/recorded-keys.json", "utf8"),
);
const random = randomNumbers(7);

// People don't play like machines, so every note is up to 8 ms early or late.
const notes = PIANO.flatMap(([beat, names, beats, velocity]) =>
  names.split(" ").map((name) => {
    const start = START + beat * BEAT + (random() - 0.5) * 0.016;
    return { key: keyOf(name), velocity, start, end: start + beats * BEAT };
  }),
).sort((a, b) => a.start - b.start);
const pedal = PEDAL.map(([down, up]) => [START + down * BEAT, START + up * BEAT] as const);

const piano = playPiano();
const band = playBand();
// The piano is as loud as all the others together.
scale(band, loudness(piano) / loudness(band));
const mix = piano.map((value, i) => value + at(band, i));
const peak = mix.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
for (const track of [piano, band, mix]) {
  scale(track, 0.9 / peak);
}
const lossless = ["-c:a", "flac", "-sample_fmt", "s16"];
save("known-mix.flac", mix, "Ten Seconds (mix)", lossless);
// What a perfect separation would make of it. The laptop's stand-in hands these in.
save("known-backing.flac", band, "Ten Seconds (backing track)", lossless);
save("known-piano.flac", piano, "Ten Seconds (piano)", lossless);
save("known-solo.mp3", piano, "Ten Seconds (solo piano)", ["-c:a", "libmp3lame", "-b:a", "160k"]);
writeFileSync(`${OUTPUT}/known.mid`, midi());
console.log(`${notes.length} notes`);

function keyOf(name: string): number {
  const step = "C D EF G A B".indexOf(name.charAt(0));
  return step + (name.includes("#") ? 1 : 0) + 12 * (Number(name.at(-1)) + 1);
}

/** Before the beginning of a sound and after its end, it's silent. */
function at(sound: Float32Array, sample: number): number {
  return sound[sample] ?? 0;
}

/** Always the same numbers, so that running this again makes the same song. */
function randomNumbers(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function playPiano() {
  const levels = [
    { level: "pp", upTo: 45, trim: 0.79 },
    { level: "mp", upTo: 70, trim: 0.92 },
    { level: "mf", upTo: 95, trim: 0.98 },
    { level: "ff", upTo: 127, trim: 1 },
  ];
  const track: Track = new Float32Array(RATE * SECONDS * 2);
  const files = new Map<string, Float32Array>();
  for (const { key, velocity, start, end } of notes) {
    // Like in src/piano/recordings.ts
    const { level, trim } = levels.find(({ upTo }) => velocity <= upTo) ?? { level: "ff", trim: 1 };
    const keys = recorded[level] ?? [];
    const near = keys.reduce((a, b) => (Math.abs(b - key) < Math.abs(a - key) ? b : a));
    const file = `${level}-${near}`;
    const sound = files.get(file) ?? decode(`public/piano/v1/${file}.ogg`);
    files.set(file, sound);
    // While the pedal is down, a note rings on after its key was released.
    const until = pedal.find(([down, up]) => down <= end && end < up)?.[1] ?? end;
    // The same note again strikes the same string.
    const again = notes.find((other) => other.key === key && other.start > start)?.start ?? SECONDS;
    const silentFrom = Math.min(until, again);
    // A damper silences a low string within a quarter of a second, and a high one within a tenth.
    const fade = (0.25 - (0.15 * (key - 21)) / 87) / 7;
    const volume = 0.3 * trim * (velocity / 127) ** 1.7;
    const speed = 2 ** ((key - near) / 12);
    addSound(track, sound, { start, speed, volume, silentFrom, fade });
  }
  return withFreeStrings(track);
}

/**
 * While the pedal is down, the dampers don't touch the strings, so all of them hum along with
 * what's played. That's how one hears the pedal. A string is a loop here: what goes in comes
 * back after one vibration, a little softer.
 */
function withFreeStrings(track: Track): Track {
  const result = Float32Array.from(track);
  for (let key = 21; key <= 108; key++) {
    const period = RATE / (440 * 2 ** ((key - 69) / 12));
    const whole = Math.floor(period - 0.5);
    const part = period - 0.5 - whole;
    const free = 10 ** ((-3 * period) / RATE / (9 - (7 * (key - 21)) / 87));
    const damped = 10 ** ((-3 * period) / RATE / 0.25);
    for (const side of [0, 1]) {
      const loop = new Float32Array(whole + 2);
      let [now, before] = [0, 0];
      for (let i = 0; i < track.length / 2; i++) {
        const time = i / RATE;
        const isFree = pedal.some(([down, up]) => down <= time && time < up);
        const late =
          at(loop, (now + loop.length - whole) % loop.length) * (1 - part) +
          at(loop, (now + loop.length - whole - 1) % loop.length) * part;
        // The strings lose their high tones first.
        const back = (late + before) / 2;
        before = late;
        const hum = isFree ? at(track, i * 2 + side) * HUM : 0;
        loop[now] = back * (isFree ? free : damped) + hum;
        result[i * 2 + side] = at(result, i * 2 + side) + back;
        now = (now + 1) % loop.length;
      }
    }
  }
  return result;
}

type Played = {
  /** All times are in seconds. */
  start: number;
  speed: number;
  volume: number;
  silentFrom: number;
  fade: number;
};

function addSound(track: Track, sound: Float32Array, played: Played) {
  const { start, speed, volume, silentFrom, fade } = played;
  const first = Math.round(start * RATE);
  for (let i = 0; first + i < track.length / 2; i++) {
    const place = i * speed;
    const left = Math.floor(place);
    const late = (first + i) / RATE - silentFrom;
    const gain = late > 0 ? volume * Math.exp(-late / fade) : volume;
    if (left * 2 + 3 >= sound.length || gain < 1e-6) {
      return;
    }
    for (const side of [0, 1]) {
      const [now, next] = [at(sound, left * 2 + side), at(sound, left * 2 + 2 + side)];
      const sample = (first + i) * 2 + side;
      track[sample] = at(track, sample) + gain * (now + (next - now) * (place - left));
    }
  }
}

/** Drums, a bass and strings. */
function playBand(): Track {
  const track: Track = new Float32Array(RATE * SECONDS * 2);
  const add = (from: number, seconds: number, sides: [left: number, right: number], wave: Wave) => {
    const first = Math.round((START + from * BEAT) * RATE);
    const length = Math.min(seconds * RATE, track.length / 2 - first);
    for (let i = 0; i < length; i++) {
      const value = wave(i / RATE);
      for (const [side, volume] of sides.entries()) {
        const sample = (first + i) * 2 + side;
        track[sample] = at(track, sample) + value * volume;
      }
    }
  };
  const noise = () => random() * 2 - 1;
  for (let beat = 0; beat < 15.5; beat += 0.5) {
    if (beat % 2 === 0) {
      const wave: Wave = (t) =>
        Math.sin(2 * Math.PI * (48 * t + 5 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 13);
      add(beat, 0.35, [0.55, 0.55], wave);
    } else if (beat % 2 === 1) {
      const wave: Wave = (t) =>
        (0.7 * noise() + 0.5 * Math.sin(2 * Math.PI * 185 * t)) * Math.exp(-t * 22);
      add(beat, 0.25, [0.22, 0.26], wave);
    }
    let before = 0;
    const hiss = () => {
      const now = noise();
      const sharp = now - before;
      before = now;
      return sharp;
    };
    add(beat, 0.12, [0.035, 0.055], (t) => hiss() * Math.exp(-t * 55));
  }
  const bass: [beat: number, name: string][] = [
    [0, "F1"],
    [1.5, "C2"],
    [2, "F1"],
    [4, "E1"],
    [6, "A1"],
    [7.5, "E2"],
    [8, "D2"],
    [9.5, "A1"],
    [10, "D2"],
    [12, "G1"],
    [13.5, "D2"],
    [14, "C2"],
  ];
  bass.forEach(([beat, name], i) => {
    const seconds = ((bass[i + 1]?.[0] ?? 15.5) - beat) * BEAT - 0.03;
    const frequency = 440 * 2 ** ((keyOf(name) - 69) / 12);
    const wave: Wave = (t) =>
      [1, 2, 3, 4].reduce(
        (sum, n) => sum + Math.sin(2 * Math.PI * frequency * n * t) / n ** 1.6,
        0,
      );
    add(beat, seconds, [0.17, 0.17], (t) => wave(t) * edges(t, seconds, 0.01) * Math.exp(-t * 0.8));
  });
  const strings: [from: number, to: number, names: string][] = [
    [0, 4, "A3 C4 E4 G4"],
    [4, 6, "G3 B3 D4"],
    [6, 8, "G3 C#4 E4"],
    [8, 12, "F3 A3 C4 E4"],
    [12, 14, "F3 A3 B3 E4"],
    [14, 15.6, "E3 G3 B3 D4"],
  ];
  for (const [from, to, names] of strings) {
    const seconds = (to - from) * BEAT;
    names.split(" ").forEach((name, i) => {
      const frequency = 440 * 2 ** ((keyOf(name) - 69) / 12);
      const wave: Wave = (t) =>
        [0.997, 1, 1.004].reduce(
          (all, detuned) =>
            all +
            [1, 2, 3, 4, 5, 6].reduce(
              (sum, n) =>
                sum + Math.sin(2 * Math.PI * frequency * detuned * n * t + n + i) / n ** 1.4,
              0,
            ),
          0,
        );
      add(
        from,
        seconds,
        i % 2 ? [0.012, 0.03] : [0.03, 0.012],
        (t) => wave(t) * edges(t, seconds, 0.12),
      );
    });
  }
  return track;
}

/** Fades in and out, so that nothing clicks. */
function edges(time: number, seconds: number, fade: number): number {
  return Math.min(1, time / fade, Math.max(0, seconds - time) / fade);
}

function loudness(track: Track): number {
  return Math.sqrt(track.reduce((sum, value) => sum + value * value, 0) / track.length);
}

function scale(track: Track, factor: number) {
  track.forEach((value, i) => {
    track[i] = value * factor;
  });
}

function decode(file: string): Float32Array {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-ac", "2", "-ar", `${RATE}`, "-f", "f32le", "-"],
    { maxBuffer: 1 << 28 },
  );
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

function save(name: string, track: Track, title: string, encoding: string[]) {
  execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-y", "-f", "f32le", "-ar", `${RATE}`, "-ac", "2", "-i", "-"],
      ...[...encoding, "-map_metadata", "-1", "-metadata", `title=${title}`],
      ...["-fflags", "+bitexact", `${OUTPUT}/${name}`],
    ],
    { input: Buffer.from(track.buffer) },
  );
}

/** The notes and the pedal as a MIDI file, at 120 quarter notes per minute. */
function midi() {
  const events = [
    ...notes.flatMap(({ key, velocity, start, end }) => [
      { at: start, data: [0x90, key, velocity] },
      { at: end, data: [0x80, key, 0] },
    ]),
    ...pedal.flatMap(([down, up]) => [
      { at: down, data: [0xb0, 64, 127] },
      { at: up, data: [0xb0, 64, 0] },
    ]),
  ].sort((a, b) => a.at - b.at);
  const track: number[] = [];
  let time = 0;
  for (const { at, data } of events) {
    const tick = Math.round(at * 2 * TICKS);
    track.push(...length(tick - time), ...data);
    time = tick;
  }
  track.push(0, 0xff, 0x2f, 0);
  const number = (value: number, bytes: number) =>
    Array.from({ length: bytes }, (_, i) => (value >> (8 * (bytes - 1 - i))) & 0xff);
  return Buffer.from([
    ...[...Buffer.from("MThd"), ...number(6, 4), ...number(0, 2), ...number(1, 2)],
    ...[...number(TICKS, 2), ...Buffer.from("MTrk"), ...number(track.length, 4), ...track],
  ]);
}

/** MIDI writes long numbers in pieces of seven bits. */
function length(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) {
    bytes.unshift((rest & 0x7f) | 0x80);
  }
  return bytes;
}
