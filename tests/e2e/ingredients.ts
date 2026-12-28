import type { Page } from "@playwright/test";
import type { Heard } from "./sound";

// Finds known recordings again in what was heard: when they began, and how loud each of them is.

/** Sound with both sides mixed together, and as many samples per second as what was heard. */
type Sound = Float32Array;
/** Which seconds of a recording to look at. */
type Part = { from: number; to: number };
type Search = Part & { heard: Heard; about: number; within?: number };

/** Opens files like the browser does. */
export async function openFiles(page: Page, files: Buffer[], rate: number): Promise<Sound[]> {
  const opened = await page.evaluate(
    async ({ files, rate }) => {
      const context = new OfflineAudioContext(2, 1, rate);
      return Promise.all(
        files.map(async (file) => {
          const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
          const sound = await context.decodeAudioData(bytes.buffer);
          const [left, right] = [0, sound.numberOfChannels - 1].map((c) => sound.getChannelData(c));
          const mixed = left?.map((value, i) => (value + (right?.[i] ?? 0)) / 2);
          const result = new Uint8Array(mixed?.buffer ?? new ArrayBuffer());
          let text = "";
          for (let i = 0; i < result.length; i += 32_768) {
            text += String.fromCharCode(...result.subarray(i, i + 32_768));
          }
          return btoa(text);
        }),
      );
    },
    { files: files.map((file) => file.toString("base64")), rate },
  );
  return opened.map((text) => new Float32Array(new Uint8Array(Buffer.from(text, "base64")).buffer));
}

/**
 * When someone began to hear this recording, or would have, in milliseconds. It looks for a part of
 * the recording around the time at which it's expected, if it had begun `about` then.
 */
export function beginningOf(sound: Sound, { from, to, heard, about, within = 1000 }: Search) {
  const part = sound.subarray(Math.round(from * heard.rate), Math.round(to * heard.rate));
  const first = Math.max(heard.startedAt, about + from * 1000 - within);
  const around = heard.mono(first, first + (to - from) * 1000 + 2 * within);
  const { shift, likeness } = findIn(around, part);
  const samples = (time: number) => Math.round((time / 1000) * heard.rate);
  return {
    at:
      heard.startedAt +
      ((samples(first - heard.startedAt) + shift - samples(from * 1000)) / heard.rate) * 1000,
    /** 1 if there was nothing else to hear, and 0 if it was something completely different. */
    likeness,
  };
}

/**
 * How loud each of these recordings was, during a part of the song: 1 is as loud as in its own
 * file. Whatever else was heard is in decibels, compared with all of it.
 */
export function volumesOf(
  sounds: Sound[],
  { heard, began, from, to }: Part & { heard: Heard; began: number },
) {
  // It counts whole samples. If a part began between two of them, a time on the clock wouldn't be
  // exact enough to always end up at the same one as the recordings.
  const first = Math.round(from * heard.rate);
  const all = heard.mono(began + (first / heard.rate) * 1000, began + to * 1000);
  const parts = sounds.map((sound) => sound.subarray(first, first + all.length));
  const together = (a: Sound, b: Sound) =>
    a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);
  // The volumes for which the least is left over. Each line is one equation.
  const volumes = solve(
    parts.map((part) => [...parts.map((other) => together(part, other)), together(part, all)]),
  );
  const left = all.map((value, i) =>
    volumes.reduce((rest, volume, p) => rest - volume * (parts[p]?.[i] ?? 0), value),
  );
  const decibels = 10 * Math.log10((together(left, left) + 1e-12) / (together(all, all) + 1e-12));
  return { volumes, somethingElse: decibels };
}

function solve(lines: number[][]): number[] {
  for (const i of lines.keys()) {
    const line = lines[i] ?? [];
    for (const [j, other] of lines.entries()) {
      const share = (other[i] ?? 0) / (line[i] || 1e-12);
      if (j !== i) {
        lines[j] = other.map((value, k) => value - share * (line[k] ?? 0));
      }
    }
  }
  return lines.map((line, i) => (line.at(-1) ?? 0) / (line[i] || 1e-12));
}

/** Where `part` fits best into a longer sound. */
function findIn(sound: Sound, part: Sound) {
  // Trying every place would take minutes. As waves, all of them can be compared at once.
  const size = 2 ** Math.ceil(Math.log2(sound.length + part.length));
  const [a, b] = [waves(sound, size), waves(part, size)];
  const product = {
    re: a.re.map((re, i) => re * (b.re[i] ?? 0) + (a.im[i] ?? 0) * (b.im[i] ?? 0)),
    // Turned around, so that the same calculation goes back from waves to sound.
    im: a.im.map((im, i) => (a.re[i] ?? 0) * (b.im[i] ?? 0) - im * (b.re[i] ?? 0)),
  };
  transform(product.re, product.im);
  const strength = (values: Sound) => values.reduce((sum, value) => sum + value * value, 0);
  const own = strength(part);
  let around = strength(sound.subarray(0, part.length));
  let best = { shift: Number.NaN, likeness: 0 };
  for (let shift = 0; shift + part.length <= sound.length; shift++) {
    const likeness = (product.re[shift] ?? 0) / size / Math.sqrt(own * Math.max(around, 1e-9));
    best = likeness > best.likeness ? { shift, likeness } : best;
    around += (sound[shift + part.length] ?? 0) ** 2 - (sound[shift] ?? 0) ** 2;
  }
  return best;
}

function waves(sound: Sound, size: number) {
  const [re, im] = [new Float64Array(size), new Float64Array(size)];
  re.set(sound);
  transform(re, im);
  return { re, im };
}

/** The usual fast Fourier transform. The length has to be a power of two. */
function transform(re: Float64Array, im: Float64Array) {
  const size = re.length;
  const get = (values: Float64Array, i: number) => values[i] ?? 0;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [get(re, j), get(re, i)];
      [im[i], im[j]] = [get(im, j), get(im, i)];
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    const half = length / 2;
    for (let k = 0; k < half; k++) {
      const [cos, sin] = [Math.cos((Math.PI * k) / half), -Math.sin((Math.PI * k) / half)];
      for (let i = k; i < size; i += length) {
        const j = i + half;
        const x = get(re, j) * cos - get(im, j) * sin;
        const y = get(re, j) * sin + get(im, j) * cos;
        [re[j], im[j]] = [get(re, i) - x, get(im, i) - y];
        [re[i], im[i]] = [get(re, i) + x, get(im, i) + y];
      }
    }
  }
}
