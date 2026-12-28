import { expect } from "@playwright/test";
import { musicBox, writeFlac } from "./flac";
import type { Note } from "./midi";
import type { Heard } from "./sound";

const RATE = 44_100;

/**
 * A recording of these notes. Behind them, it has a high tone that never stops. Wherever the sound
 * has a gap, that tone has one too.
 */
export function withTone(notes: Note[], seconds: number) {
  const tone = (i: number) => 0.05 * Math.sin((2 * Math.PI * 9000 * i) / RATE);
  return writeFlac([musicBox(notes, seconds, RATE).map((value, i) => value + tone(i))], RATE);
}

/** Checks that the tone never gets softer, not even for as many milliseconds as `atOnce`. */
export function expectNoGap(heard: Heard, from: number, to: number, atOnce = 5) {
  const high = heard.high();
  const levels = Array.from({ length: Math.floor((to - from) / 2) }, (_, i) =>
    high.level(from + 2 * i, from + 2 * i + atOnce),
  );
  // Even if it's gone for most of the time, its usual volume isn't silence.
  const usual = levels.toSorted((a, b) => b - a)[Math.floor(levels.length / 20)] ?? 0;
  const gaps = levels.flatMap((level, i) => (level < usual - 3 ? [2 * i] : []));
  const where = `${gaps.length * 2} ms without the tone that never stops, from ${gaps[0]} ms on`;
  expect(gaps.length, where).toBe(0);
}
