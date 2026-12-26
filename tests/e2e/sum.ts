import type { Page } from "@playwright/test";

export type Tracks<T> = { original: T; backing: T; piano: T };

/**
 * Adds the backing track and the piano up again, and compares every number with the original. The
 * browser opens the files here, like it does when someone listens to them.
 */
export function sumOf(page: Page, files: Tracks<Buffer>) {
  const texts = Object.values(files).map((file) => file.toString("base64"));
  return page.evaluate(async (files) => {
    // At the rate of the files, so that the browser doesn't change a single number.
    const context = new OfflineAudioContext(2, 1, 44_100);
    const tracks = await Promise.all(
      files.map((file) =>
        context.decodeAudioData(Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer),
      ),
    );
    const loudness = tracks.map((track) => {
      const sound = track.getChannelData(0);
      return 10 * Math.log10(sound.reduce((sum, v) => sum + v * v, 0) / sound.length + 1e-12);
    });
    // The files hold whole numbers from -32768 to 32767. The browser has turned them into
    // fractions, but not in the same way above and below zero. This turns them back.
    const whole = (value = 0) => Math.round(value * (value < 0 ? 32_768 : 32_767));
    const longest = Math.max(...tracks.map((track) => track.length));
    let largestDifference = 0;
    for (const side of [0, 1]) {
      const [original, backing, piano] = tracks.map((track) => track.getChannelData(side));
      for (let i = 0; i < longest; i++) {
        const difference = whole(original?.[i]) - whole(backing?.[i]) - whole(piano?.[i]);
        largestDifference = Math.max(largestDifference, Math.abs(difference));
      }
    }
    return {
      /** How many moments the original has. Each of them has a number for both sides. */
      moments: tracks[0]?.length ?? 0,
      largestDifference,
      /** In decibels. 0 is as loud as possible. */
      loudness: { backing: loudness[1] ?? 0, piano: loudness[2] ?? 0 },
    };
  }, texts);
}
