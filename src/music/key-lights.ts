import { KEYS } from "~/piano/keys";
import type { Music } from "./midi";

/** A key is held, or it was let go and its note rings on because of the pedal. */
export type Light = "held" | "ringing";

/** Which keys are lit at a place in the song. */
export function lightsAt({ notes }: Music, place: number): Map<number, Light> {
  const lights = new Map<number, Light>();
  for (const { key, start, end, silent } of notes) {
    if (start > place) {
      break;
    }
    if (silent > place) {
      lights.set(key, end > place ? "held" : "ringing");
    }
  }
  return lights;
}

export const isPedalDown = ({ pedal }: Music, place: number) =>
  pedal.some(({ start, end }) => start <= place && place < end);

/** Shows the lights on a keyboard, which has one element for every key. */
export function showLights(keyboard: HTMLElement, lights: Map<number, Light>) {
  for (const [i, { midi }] of KEYS.entries()) {
    const key = keyboard.children[i] as HTMLElement;
    const light = lights.get(midi);
    if (key.dataset.light !== light) {
      if (light) {
        key.dataset.light = light;
      } else {
        delete key.dataset.light;
      }
    }
  }
}
