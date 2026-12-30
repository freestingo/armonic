// Makes the songs for the tests from Armonic's own piano recordings: the first two bars of
// Bach's Prelude in C major, once in every format that Armonic takes.
//
//   node scripts/make-test-songs.ts
//
// It needs ffmpeg, and only has to run again to change the songs.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OUTPUT = "tests/songs";
const RATE = 48000;
const STEP = 0.2;
const recorded: number[] = JSON.parse(readFileSync("src/piano/recorded-keys.json", "utf8")).mf;
const bars = [
  [60, 64, 67, 72, 76, 67, 72, 76],
  [60, 62, 69, 74, 77, 69, 74, 77],
];
const notes = bars.flatMap((bar) => [...bar, ...bar]);

const inputs: string[] = [];
const parts = notes.map((key, i) => {
  const nearest = recorded.reduce((a, b) => (Math.abs(b - key) < Math.abs(a - key) ? b : a));
  inputs.push("-i", `public/piano/v1/mf-${nearest}.ogg`);
  const speed = 2 ** ((key - nearest) / 12);
  return (
    `[${i}:a]asetrate=${Math.round(RATE * speed)},aresample=${RATE},atrim=0:1.2,` +
    `afade=t=out:st=0.5:d=0.7,volume=0.35,adelay=${Math.round(i * STEP * 1000)}:all=1[n${i}]`
  );
});
const all = notes.map((_, i) => `[n${i}]`).join("");
const song = `${parts.join(";")};${all}amix=inputs=${notes.length}:normalize=0,aresample=22050[song]`;

const formats = {
  mp3: ["-c:a", "libmp3lame", "-b:a", "64k"],
  m4a: ["-c:a", "aac", "-b:a", "64k"],
  flac: ["-c:a", "flac", "-sample_fmt", "s16"],
  wav: ["-c:a", "pcm_s16le"],
  ogg: ["-c:a", "libvorbis", "-q:a", "2"],
};
mkdirSync(OUTPUT, { recursive: true });
const make = (file: string, ...options: string[]) =>
  execFileSync("ffmpeg", ["-v", "error", "-y", ...options, "-fflags", "+bitexact", file]);
for (const [format, encoding] of Object.entries(formats)) {
  make(
    `${OUTPUT}/prelude.${format}`,
    ...[...inputs, "-filter_complex", song, "-map", "[song]", "-ac", "1", ...encoding],
    ...["-map_metadata", "-1", "-metadata", `title=Prelude (${format.toUpperCase()})`],
  );
}
// Three recordings that a test can tell apart by their pitch: the keys A3, A4 and A5.
for (const key of [57, 69, 81]) {
  const frequency = 440 * 2 ** ((key - 69) / 12);
  make(
    `${OUTPUT}/tone-${key}.flac`,
    ...["-f", "lavfi", "-i", `sine=frequency=${frequency}:sample_rate=22050:duration=6`],
    ...["-c:a", "flac", "-sample_fmt", "s16"],
  );
}
// Something that Armonic doesn't take: a video, although it has sound.
make(
  `${OUTPUT}/video.mp4`,
  ...["-f", "lavfi", "-i", "color=teal:size=64x64:rate=5:duration=1"],
  ...["-f", "lavfi", "-i", "sine=duration=1", "-c:v", "libx264", "-c:a", "aac", "-b:a", "32k"],
);

// The same notes as a MIDI file, with the pedal held down during each half of a bar. This is
// what the laptop's stand-in hands in as its result.
const TICKS = 480;
const bytes = (value: number, count: number) => [
  ...Buffer.from(value.toString(16).padStart(count * 2, "0"), "hex"),
];
const events = notes.flatMap((key, i) => [
  { at: i * 120, data: [0x90, key, 70 + (i % 8) * 5] },
  { at: i * 120 + 110, data: [0x80, key, 0] },
  ...(i % 8 === 0 ? [{ at: i * 120, data: [0xb0, 64, 127] }] : []),
  ...(i % 8 === 7 ? [{ at: i * 120 + 115, data: [0xb0, 64, 0] }] : []),
]);
events.sort((a, b) => a.at - b.at);
let time = 0;
// A quarter note lasts four steps, so one step is 120 ticks.
const track = [0, 0xff, 0x51, 3, ...bytes(Math.round(STEP * 4 * 1e6), 3)];
for (const { at, data } of events) {
  track.push(at - time, ...data);
  time = at;
}
track.push(0, 0xff, 0x2f, 0);
writeFileSync(
  `${OUTPUT}/prelude.mid`,
  Buffer.from([
    ...[...Buffer.from("MThd"), ...bytes(6, 4), ...bytes(0, 2), ...bytes(1, 2), ...bytes(TICKS, 2)],
    ...[...Buffer.from("MTrk"), ...bytes(track.length, 4), ...track],
  ]),
);
