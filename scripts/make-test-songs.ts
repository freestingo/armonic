// Makes the songs for the tests from Armonic's own piano recordings: the first two bars of
// Bach's Prelude in C major, once in every format that Armonic takes.
//
//   node scripts/make-test-songs.ts
//
// It needs ffmpeg, and only has to run again to change the songs.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { midiFile, note, pedal } from "./midi.ts";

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
// A beat lasts four steps, so one step is 120 ticks.
const step = TICKS / 4;
writeFileSync(
  `${OUTPUT}/prelude.mid`,
  midiFile(TICKS, [
    { tick: 0, event: { type: "setTempo", microsecondsPerBeat: Math.round(STEP * 4 * 1e6) } },
    ...notes.flatMap((key, i) => [
      ...note(key, 70 + (i % 8) * 5, i * step, i * step + 110),
      ...(i % 8 === 0 ? pedal(i * step, (i + 7) * step + 115) : []),
    ]),
  ]),
);
