/** How many samples per second the piano's recordings have. */
const RATE = 48_000;
/**
 * Between two samples, browsers simply draw a straight line. With half of the samples, that takes away
 * some of the treble. This much more of it makes up for that, up to tones of 8000 Hz.
 */
const TREBLE = 0.12;

/** Opens files with half of their samples, which takes half of the memory. */
export function halfRateOpener() {
  const context = new OfflineAudioContext(2, 1, RATE / 2);
  return async (file: ArrayBuffer): Promise<AudioBuffer> => {
    const sound = await context.decodeAudioData(file);
    for (let side = 0; side < sound.numberOfChannels; side++) {
      addTreble(sound.getChannelData(side));
    }
    return sound;
  };
}

/** Makes every sample stand out a little more from its two neighbours. */
export function addTreble(sound: Float32Array) {
  let before = 0;
  for (let i = 0; i < sound.length; i++) {
    const now = sound[i] ?? 0;
    sound[i] = now + TREBLE * (2 * now - before - (sound[i + 1] ?? 0));
    before = now;
  }
}
