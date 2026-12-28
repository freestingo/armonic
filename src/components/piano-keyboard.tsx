import { type PointerEvent, type Ref, useEffect, useRef, useState } from "react";
import { isC, KEYS, type Key, touchFromPosition } from "~/piano/keys";
import type { Note, Piano } from "~/piano/piano";

const percent = (share: number) => `${share * 100}%`;

/**
 * The 88 keys. Without a piano they're visible, but can't be played yet. While keys are held, the
 * names of their notes appear above them, on top of whatever is there.
 */
export function PianoKeyboard({
  piano,
  ref,
}: {
  piano: Piano | undefined;
  /** The element that contains all keys, from the lowest to the highest. */
  ref?: Ref<HTMLFieldSetElement>;
}) {
  const sounding = useRef(new Map<number, Note>());
  const [held, setHeld] = useState<ReadonlyMap<number, Key>>(new Map());

  // One finger or mouse holds one key, wherever it moves after pressing it.
  function press(event: PointerEvent<HTMLButtonElement>, key: Key) {
    if (!piano || event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = event.currentTarget.getBoundingClientRect();
    const height = (event.clientY - box.top) / box.height;
    letGo(event.pointerId);
    sounding.current.set(event.pointerId, piano.press(key.midi, touchFromPosition(height)));
    setHeld((before) => new Map(before).set(event.pointerId, key));
  }

  function letGo(pointer: number) {
    sounding.current.get(pointer)?.release();
    sounding.current.delete(pointer);
    setHeld((before) => new Map([...before].filter(([holder]) => holder !== pointer)));
  }

  // Leaving the window mid-press would otherwise leave a note hanging.
  useEffect(() => {
    const letGoOfAll = () => {
      for (const note of sounding.current.values()) {
        note.release();
      }
      sounding.current.clear();
      setHeld(new Map());
    };
    window.addEventListener("blur", letGoOfAll);
    return () => {
      window.removeEventListener("blur", letGoOfAll);
      letGoOfAll();
    };
  }, []);

  const heldKeys = new Set(held.values());
  return (
    <div className="relative">
      <div
        className="pointer-events-none absolute inset-x-3 bottom-full z-1 h-11"
        aria-live="polite"
      >
        {[...heldKeys].map((key) => (
          <span
            key={key.midi}
            data-testid="note-name"
            className="key-label"
            style={{ left: percent(key.left + key.width / 2) }}
          >
            {key.name}
          </span>
        ))}
      </div>
      <fieldset
        ref={ref}
        aria-label="Piano"
        disabled={!piano}
        className="keyboard relative h-[clamp(9rem,26vh,15rem)] touch-none select-none"
      >
        {KEYS.map((key) => (
          <button
            key={key.midi}
            type="button"
            tabIndex={-1}
            aria-label={key.name}
            aria-pressed={heldKeys.has(key)}
            className={key.black ? "black-key" : "white-key"}
            style={{ left: percent(key.left), width: percent(key.width) }}
            onPointerDown={(event) => press(event, key)}
            onPointerUp={(event) => letGo(event.pointerId)}
            onPointerCancel={(event) => letGo(event.pointerId)}
          >
            {isC(key) && <span className="key-name">{key.name}</span>}
          </button>
        ))}
      </fieldset>
    </div>
  );
}
