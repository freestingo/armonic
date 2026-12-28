import { type PointerEvent, useEffect, useRef, useState } from "react";
import { FallingNotes, percent } from "~/music/falling-notes";
import { isPedalDown } from "~/music/key-lights";
import type { Playback } from "~/music/playback";
import { useAtPlace, usePlace } from "~/music/use-place";
import { isC, KEYS } from "~/piano/keys";
import { usePassage } from "./passage-buttons";

type Point = { x: number; y: number };

/** The notes that fall onto the keys below, with the pedal, and the name of the note under the mouse. */
export function Roll({ playback }: { playback: Playback }) {
  const notes = useRef<HTMLDivElement>(null);
  const falling = useRef<FallingNotes>(undefined);
  const [mouse, setMouse] = useState<Point>();
  const [pointed, setPointed] = useState<string>();
  const isDown = useAtPlace(playback, (place) => isPedalDown(playback.music, place));
  const { start, end } = usePassage(playback);

  useEffect(() => {
    const place = notes.current;
    if (place) {
      falling.current = new FallingNotes(place, playback.music);
    }
    return () => place?.replaceChildren();
  }, [playback]);

  function lookUnder(point: Point | undefined) {
    const note = point && document.elementFromPoint(point.x, point.y)?.closest("[data-note]");
    setPointed(note instanceof HTMLElement ? note.dataset.note : undefined);
  }
  // While the song plays, other notes pass under a mouse that rests.
  usePlace(playback, (place) => {
    falling.current?.show(place);
    lookUnder(mouse);
  });
  function follow(event: PointerEvent) {
    const point = { x: event.clientX, y: event.clientY };
    setMouse(point);
    lookUnder(point);
  }

  return (
    <div
      className="relative min-h-0 flex-1 overflow-hidden border-t"
      onPointerMove={follow}
      onPointerLeave={() => {
        setMouse(undefined);
        setPointed(undefined);
      }}
    >
      {KEYS.filter(isC).map(({ name, left }) => (
        <div
          key={name}
          className="absolute inset-y-0 w-px bg-foreground/8"
          style={{ left: `${left * 100}%` }}
        />
      ))}
      <p
        data-down={isDown || undefined}
        className="absolute bottom-3 left-4 rounded-full bg-muted px-3 py-1 text-sm font-semibold text-muted-foreground data-down:bg-primary data-down:text-primary-foreground"
      >
        Pedal
      </p>
      <div ref={notes} className="absolute inset-0" />
      {[start, end].map((at) => at !== undefined && <Mark key={at} at={at} playback={playback} />)}
      {mouse && pointed && (
        <div
          className="pointer-events-none fixed z-1 -translate-y-full"
          style={{ left: mouse.x, top: mouse.y }}
        >
          <span data-testid="pointed-note" className="key-label">
            {pointed}
          </span>
        </div>
      )}
    </div>
  );
}

/** A line where the passage begins or ends. It falls together with the notes. */
function Mark({ at, playback }: { at: number; playback: Playback }) {
  const line = useRef<HTMLDivElement>(null);
  usePlace(playback, (place) => {
    if (line.current) {
      line.current.style.transform = `translateY(${percent(place - at)})`;
    }
  });
  return (
    <div
      ref={line}
      className="pointer-events-none absolute inset-0 border-b-2 border-dashed border-foreground/50"
    />
  );
}
