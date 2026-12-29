import { type PointerEvent, useEffect, useRef, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { FallingNotes, percent } from "~/music/falling-notes";
import { isPedalDown } from "~/music/key-lights";
import type { Playback } from "~/music/playback";
import { usePassage } from "~/music/use-passage";
import { useAtPlace, usePlace } from "~/music/use-place";
import { isC, KEYS } from "~/piano/keys";
import type { Fingers } from "~/piano/part";
import type { Grip } from "~/piano/use-part";
import { place } from "./piano-keyboard";

type Point = { x: number; y: number };
type Props = {
  playback: Playback;
  /** Someone has tapped on it with a finger. */
  onTap: () => void;
  /** What happens when two fingers move on it. */
  grip: Grip;
};

/** A finger that stays for this many milliseconds isn't a tap. It asks for the name of a note. */
const HOLD = 350;
/** A finger that taps never stays completely still. It may move this far, in pixels. */
const STILL = 12;
/** A finger hides what's under it, so the name of the note is this much higher. */
const ABOVE_FINGER = 44;

/**
 * The notes that fall onto the keys below, with the pedal, and the name of the note under the mouse
 * or under a finger that rests there.
 */
export function Roll({ playback, onTap, grip }: Props) {
  const notes = useRef<HTMLDivElement>(null);
  const falling = useRef<FallingNotes>(undefined);
  const [pointer, setPointer] = useState<Point & { isFinger: boolean }>();
  const [pointed, setPointed] = useState<string>();
  const fingers = useRef(new Map<number, Point>());
  /** Where a single finger came down, as long as it can still become a tap. */
  const tap = useRef<Point & { waiting: ReturnType<typeof setTimeout> }>(undefined);
  const isDown = useAtPlace(playback, (now) => isPedalDown(playback.music, now));
  const { start, end } = usePassage(playback);

  useEffect(() => {
    const box = notes.current;
    if (box) {
      falling.current = new FallingNotes(box, playback.music);
    }
    return () => box?.replaceChildren();
  }, [playback]);
  useEffect(() => () => clearTimeout(tap.current?.waiting), []);

  function lookUnder(point: Point | undefined) {
    const note = point && document.elementFromPoint(point.x, point.y)?.closest("[data-note]");
    setPointed(note instanceof HTMLElement ? note.dataset.note : undefined);
  }
  // While the song plays, other notes pass under a mouse that rests.
  usePlace(playback, (now) => {
    falling.current?.show(now);
    lookUnder(pointer);
  });
  function follow(point: Point, isFinger: boolean) {
    setPointer({ ...point, isFinger });
    lookUnder(point);
  }
  function leave() {
    setPointer(undefined);
    setPointed(undefined);
  }
  function noTap() {
    clearTimeout(tap.current?.waiting);
    tap.current = undefined;
  }

  function takeWith(box: Element) {
    const two = across(box, fingers.current);
    if (two) {
      grip.take(two);
    }
  }

  function down(event: PointerEvent) {
    if (event.pointerType !== "touch") {
      return;
    }
    // The note under a finger may be gone before the finger is.
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointOf(event);
    fingers.current.set(event.pointerId, point);
    noTap();
    leave();
    takeWith(event.currentTarget);
    if (fingers.current.size === 1) {
      const waiting = setTimeout(() => {
        tap.current = undefined;
        follow(point, true);
      }, HOLD);
      tap.current = { ...point, waiting };
    }
  }

  function move(event: PointerEvent) {
    const point = pointOf(event);
    if (event.pointerType !== "touch") {
      follow(point, false);
      return;
    }
    if (!fingers.current.has(event.pointerId)) {
      return;
    }
    fingers.current.set(event.pointerId, point);
    const two = across(event.currentTarget, fingers.current);
    if (two) {
      grip.move(two);
    } else if (pointer) {
      follow(point, true);
    } else if (tap.current && distance(tap.current, point) > STILL) {
      noTap();
    }
  }

  function up(event: PointerEvent) {
    fingers.current.delete(event.pointerId);
    takeWith(event.currentTarget);
    const isTap = tap.current !== undefined;
    noTap();
    leave();
    if (isTap) {
      onTap();
    }
  }

  return (
    <div
      data-testid="notes"
      className="relative min-h-0 flex-1 touch-none overflow-hidden border-t select-none [-webkit-touch-callout:none]"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(event) => event.pointerType === "touch" && up(event)}
      onPointerCancel={(event) => {
        noTap();
        up(event);
      }}
      onPointerLeave={(event) => event.pointerType !== "touch" && leave()}
    >
      {KEYS.filter(isC).map(({ name, left }) => (
        <div
          key={name}
          className="at-key absolute inset-y-0 w-px bg-foreground/8"
          style={place(left)}
        />
      ))}
      <Badge
        render={<p />}
        variant={isDown ? "default" : "secondary"}
        data-down={isDown || undefined}
        className="absolute bottom-3 left-4 h-7 px-3 text-sm phone:bottom-2 phone:left-2"
      >
        Pedal
      </Badge>
      <div ref={notes} className="absolute inset-0" />
      {[start, end].map((at) => at !== undefined && <Mark key={at} at={at} playback={playback} />)}
      {pointer && pointed && (
        <div
          className="pointer-events-none fixed z-1 -translate-y-full"
          style={{ left: pointer.x, top: pointer.y - (pointer.isFinger ? ABOVE_FINGER : 0) }}
        >
          <span data-testid="pointed-note" className="key-label">
            {pointed}
          </span>
        </div>
      )}
    </div>
  );
}

const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where two fingers are across this box. With fewer or more of them, there's nothing to pull. */
function across(box: Element, fingers: Map<number, Point>): Fingers | undefined {
  const { left, width } = box.getBoundingClientRect();
  const [one, other, third] = [...fingers.values()].map(({ x }) => (x - left) / width);
  return one !== undefined && other !== undefined && third === undefined ? [one, other] : undefined;
}

/** A line where the passage begins or ends. It falls together with the notes. */
function Mark({ at, playback }: { at: number; playback: Playback }) {
  const line = useRef<HTMLDivElement>(null);
  usePlace(playback, (now) => {
    if (line.current) {
      line.current.style.transform = `translateY(${percent(now - at)})`;
    }
  });
  return (
    <div
      ref={line}
      className="pointer-events-none absolute inset-0 border-b-2 border-dashed border-foreground/50"
    />
  );
}
