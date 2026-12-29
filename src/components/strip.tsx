import { type PointerEvent, useMemo, useRef } from "react";
import type { Music } from "~/music/midi";
import type { Playback } from "~/music/playback";
import { usePassage } from "~/music/use-passage";
import { useAtPlace, usePlace } from "~/music/use-place";
import { clock } from "~/songs/clock";

/** A small picture of all notes in the song. A click or drag on it jumps to that place. */
export function Strip({ playback }: { playback: Playback }) {
  const { music, seconds } = playback;
  const line = useRef<HTMLDivElement>(null);
  const second = useAtPlace(playback, Math.floor);
  usePlace(playback, (place) => {
    if (line.current) {
      line.current.style.transform = `translateX(${(place / seconds) * 100}%)`;
    }
  });
  const picture = useMemo(() => draw(music), [music]);
  const { start, end, repeats } = usePassage(playback);
  const across = (place: number) => `${(place / seconds) * 100}%`;

  function jump({ currentTarget, clientX }: PointerEvent) {
    const { left, width } = currentTarget.getBoundingClientRect();
    playback.jumpTo(((clientX - left) / width) * seconds);
  }

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Place in the song"
      aria-valuemin={0}
      aria-valuemax={Math.floor(seconds)}
      aria-valuenow={second}
      aria-valuetext={`${clock(second)} of ${clock(seconds)}`}
      className="relative mx-6 mb-3 h-12 shrink-0 cursor-pointer touch-none phone:mx-2 phone:mb-0 phone:h-11"
      onPointerDown={(event) => {
        if (event.button === 0) {
          event.currentTarget.setPointerCapture(event.pointerId);
          jump(event);
        }
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          jump(event);
        }
      }}
    >
      {/* On a phone, it's thinner than what a finger can touch. */}
      <div className="absolute inset-0 overflow-hidden rounded-lg bg-muted phone:inset-y-2">
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${seconds} ${picture.height}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full fill-none stroke-foreground/60 stroke-[1.5]"
        >
          <path d={picture.path} vectorEffect="non-scaling-stroke" strokeLinecap="square" />
        </svg>
        {start !== undefined && (
          <div
            data-testid="passage"
            data-off={!repeats || undefined}
            className="absolute inset-y-0 border-x-2 border-foreground/60 bg-primary/25 data-off:bg-foreground/10"
            style={{ left: across(start), width: end && across(end - start) }}
          />
        )}
        <div
          ref={line}
          data-testid="now"
          className="absolute inset-0 border-l-2 border-primary will-change-transform"
        />
      </div>
    </div>
  );
}

/** Every note as a short line. Only the keys that the song uses count, with some space around them. */
function draw({ notes }: Music) {
  const keys = notes.map(({ key }) => key);
  const highest = keys.reduce((max, key) => Math.max(max, key), 60) + 4;
  const lowest = keys.reduce((min, key) => Math.min(min, key), 60) - 4;
  return {
    height: highest - lowest,
    path: notes.map(({ key, start, end }) => `M${start} ${highest - key}H${end}`).join(""),
  };
}
