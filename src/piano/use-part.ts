import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { type Fingers, type Part, pulled } from "./part";

/** Two fingers that hold the keys. */
export type Grip = {
  /** They have just come down. */
  take: (fingers: Fingers) => void;
  move: (fingers: Fingers) => void;
};

/**
 * Lets a part of the keyboard fill the screen, and two fingers change it. Everything in this frame
 * that belongs to a key goes by the two numbers that are set here (see `at-key` in `styles.css`).
 */
export function usePart(frame: RefObject<HTMLElement | null>, first: Part): Grip {
  const part = useRef(first);
  const show = useCallback(
    (next: Part) => {
      part.current = next;
      frame.current?.style.setProperty("--part-left", String(next.left));
      frame.current?.style.setProperty("--part-width", String(next.width));
    },
    [frame],
  );
  // Before the first picture, so that nothing jumps.
  useLayoutEffect(() => show(first), [first, show]);

  return useMemo(() => {
    let begin: { part: Part; fingers: Fingers } | undefined;
    return {
      take(fingers) {
        begin = { part: part.current, fingers };
      },
      // Always measured from the beginning. Otherwise, the keys would slip away from under the
      // fingers at the ends of the keyboard.
      move(fingers) {
        if (begin) {
          show(pulled(begin.part, begin.fingers, fingers));
        }
      },
    };
  }, [show]);
}
