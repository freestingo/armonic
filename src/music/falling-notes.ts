import { KEYS, LOWEST_KEY } from "~/piano/keys";
import type { Music, Note } from "./midi";

/** How many seconds of the song are visible above the keys. */
const VISIBLE = 4;
/** The page only has the notes around the current place, in portions of this many seconds. */
const PORTION = 5;

type Portion = Music & {
  start: number;
  /** When nothing of it is visible any more. */
  end: number;
  /** The pedal is behind all notes, so it has a part of its own. */
  parts: [pedal: HTMLElement, notes: HTMLElement] | undefined;
};

/**
 * Draws the notes above the keys and lets them fall. A note reaches the lower edge at its start.
 * It only moves what's there already, which browsers do smoothly.
 */
export class FallingNotes {
  readonly #place: HTMLElement;
  readonly #portions: Portion[];

  constructor(place: HTMLElement, music: Music) {
    this.#place = place;
    this.#portions = inPortions(music);
  }

  show(place: number) {
    for (const portion of this.#portions) {
      if (portion.start < place + VISIBLE && portion.end > place) {
        portion.parts ??= this.#draw(portion);
        for (const part of portion.parts) {
          part.style.transform = `translateY(${percent(place - portion.start)})`;
        }
      } else if (portion.parts) {
        for (const part of portion.parts) {
          part.remove();
        }
        portion.parts = undefined;
      }
    }
  }

  #draw({ start, notes, pedal }: Portion): NonNullable<Portion["parts"]> {
    const box = (className: string, from: number, to: number) => {
      const element = document.createElement("div");
      element.className = className;
      element.style.bottom = percent(from - start);
      element.style.height = percent(to - from);
      return element;
    };
    const behind = element("falling-part");
    behind.append(...pedal.map((down) => box("falling-pedal", down.start, down.end)));
    const front = element("falling-part");
    front.append(
      ...notes.flatMap((note) => {
        const key = KEYS[note.key - LOWEST_KEY];
        if (!key) {
          return [];
        }
        const bar = box(key.black ? "falling-note z-1" : "falling-note", note.start, note.end);
        bar.dataset.note = key.name;
        bar.style.setProperty("--strength", `${strengthOf(note)}%`);
        const tail = box("falling-tail", note.end, note.silent);
        for (const part of [bar, tail]) {
          part.classList.add("over-key");
          part.style.setProperty("--left", String(key.left));
          part.style.setProperty("--width", String(key.width));
        }
        return note.silent > note.end ? [tail, bar] : [bar];
      }),
    );
    this.#place.prepend(behind);
    this.#place.append(front);
    return [behind, front];
  }
}

/** The harder a note was struck, the stronger its colour, from 35 to 100 percent. */
function strengthOf({ velocity }: Note): number {
  return Math.round(35 + 65 * Math.min(1, Math.max(0, (velocity - 20) / 90)));
}

/** A length of time as a part of the height of what's visible. */
export const percent = (seconds: number) => `${((seconds / VISIBLE) * 100).toFixed(4)}%`;

function element(className: string) {
  const made = document.createElement("div");
  made.className = className;
  return made;
}

function inPortions({ notes, pedal }: Music): Portion[] {
  const portions = new Map<number, Portion>();
  const portionAt = (time: number, end: number) => {
    const start = Math.floor(time / PORTION) * PORTION;
    const portion = portions.get(start) ?? { start, end, notes: [], pedal: [], parts: undefined };
    portion.end = Math.max(portion.end, end);
    portions.set(start, portion);
    return portion;
  };
  for (const note of notes) {
    portionAt(note.start, note.silent).notes.push(note);
  }
  for (const down of pedal) {
    portionAt(down.start, down.end).pedal.push(down);
  }
  return [...portions.values()];
}
