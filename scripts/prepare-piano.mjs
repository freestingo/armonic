// Makes Armonic's piano recordings from the Splendid Grand Piano, which AKAI
// released into the public domain: https://github.com/sfzinstruments/SplendidGrandPiano
//
//   node scripts/prepare-piano.mjs <folder with a copy of that repo>
//
// It keeps a recording for every third key at four loudness levels, cuts the silence
// before each note, and corrects recordings that are out of tune. It
// needs ffmpeg, and only has to run again to change the recordings.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 48000;
const LEVELS = ["pp", "mp", "mf", "ff"];
const OUTPUT = "public/piano/v1";
const LIST = "src/piano/recorded-keys.json";

const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/prepare-piano.mjs <folder>");
  process.exit(2);
}

rmSync(OUTPUT, { recursive: true, force: true });
mkdirSync(OUTPUT, { recursive: true });
const recordings = {};
const corrections = [];
let seconds = 0;
for (const level of LEVELS) {
  const available = readMap(level);
  const wanted = Array.from({ length: 30 }, (_, i) => 21 + i * 3);
  const chosen = new Set(wanted.map((key) => nearest([...available.keys()], key)));
  recordings[level] = [...chosen].sort((a, b) => a - b);
  for (const key of recordings[level]) {
    seconds += convert(level, key, available.get(key));
  }
}
writeFileSync(LIST, `${JSON.stringify(recordings, null, 2)}\n`);
const files = Object.values(recordings).flat().length;
console.log(`${files} recordings, ${Math.round(seconds)} seconds`);
console.log(
  corrections.length ? `Corrected the tuning of:\n${corrections.join("\n")}` : "All in tune",
);

function readMap(level) {
  const lines = readFileSync(join(source, "Data", `${level.toUpperCase()}.txt`), "utf8").split(
    "\n",
  );
  const regions = lines
    .map((line) => ({
      file: line.match(/sample=(.+?)\.(?:\$EXT|flac)/i)?.[1],
      key: Number(line.match(/pitch_keycenter=(\d+)/)?.[1] ?? line.match(/\bkey=(\d+)/)?.[1]),
    }))
    .filter(({ file, key }) => file && key);
  return new Map(
    regions.map(({ file, key }) => [key, `${file.replaceAll("$DYN", level.toUpperCase())}.flac`]),
  );
}

function decode(file) {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-ac", "1", "-ar", `${RATE}`, "-f", "f32le", "-"],
    { maxBuffer: 1 << 28 },
  );
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
}

function findOnset(mono) {
  const peak = mono.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  return mono.findIndex((value) => Math.abs(value) > peak * 0.02);
}

function convert(level, key, file) {
  const input = join(source, "Samples", file);
  const output = join(OUTPUT, `${level}-${key}.ogg`);
  const mono = decode(input);
  const onset = findOnset(mono);
  const start = Math.max(0, onset / RATE - 0.003);
  const length = mono.length / RATE - start;
  const cents = tuning(mono, onset, key);
  // A few recordings are audibly off. Playing them slightly slower or faster fixes that.
  const offKey = Math.abs(cents) > 40;
  const speed = offKey ? 2 ** (-cents / 1200) : 1;
  if (offKey) {
    corrections.push(`  ${level}-${key} (${file}) by ${Math.round(-cents)} cents`);
  }
  execFileSync("ffmpeg", [
    ...["-v", "error", "-y", "-ss", `${start}`, "-i", input],
    ...[
      "-af",
      `aresample=${RATE},asetrate=${Math.round(RATE * speed)},aresample=${RATE},afade=t=in:d=0.001,afade=t=out:st=${Math.max(0, length / speed - 0.8)}:d=0.8`,
    ],
    ...["-ar", `${RATE}`, "-c:a", "libopus", "-b:a", "96k", "-map_metadata", "-1"],
    output,
  ]);
  const result = decode(output);
  const [delay, error] = [findOnset(result) / RATE, tuning(result, findOnset(result), key)];
  if (delay > 0.015 || Math.abs(error) > 45) {
    throw new Error(`${output} starts after ${delay}s and is ${Math.round(error)} cents off`);
  }
  return length;
}

/** How far a recording is from the key it should be, in cents. */
function tuning(mono, onset, key) {
  return key < 90 ? tuningByRepetition(mono, onset, key) : tuningByTone(mono, onset, key);
}

/** The highest notes fade within moments, so look for their tone right after the hammer strikes. */
function tuningByTone(mono, onset, key) {
  const part = mono.subarray(onset + RATE * 0.01, onset + RATE * 0.13);
  let best = { cents: 0, power: -1 };
  for (let cents = -150; cents <= 150; cents += 2) {
    const step = (2 * Math.PI * 440 * 2 ** ((key - 69) / 12 + cents / 1200)) / RATE;
    let [re, im] = [0, 0];
    for (let i = 0; i < part.length; i++) {
      const smooth = Math.sin((Math.PI * i) / part.length) ** 2;
      re += part[i] * smooth * Math.cos(step * i);
      im += part[i] * smooth * Math.sin(step * i);
    }
    best = re * re + im * im > best.power ? { cents, power: re * re + im * im } : best;
  }
  return best.cents;
}

/** Lower notes: find the delay after which the sound repeats itself. */
function tuningByRepetition(mono, onset, key) {
  const expected = RATE / (440 * 2 ** ((key - 69) / 12));
  const from = onset + Math.round(RATE * 0.15);
  const size = Math.min(
    Math.round(expected * 40),
    Math.round(RATE * 0.5),
    mono.length - from - 4000,
  );
  let best = { lag: expected, score: -Infinity };
  for (let lag = expected * 0.94; lag <= expected * 1.06; lag += Math.max(expected / 800, 0.02)) {
    let score = 0;
    for (let i = 0; i < size; i++) {
      const at = from + i + lag;
      const left = Math.floor(at);
      score += mono[from + i] * (mono[left] + (at - left) * (mono[left + 1] - mono[left]));
    }
    best = score > best.score ? { lag, score } : best;
  }
  return 1200 * Math.log2(expected / best.lag);
}

function nearest(keys, wanted) {
  return keys.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a));
}
