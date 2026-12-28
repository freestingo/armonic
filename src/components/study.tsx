import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, PauseIcon, PlayIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { audioClock, safetyNet } from "~/audio/clock";
import { Downloads } from "~/components/downloads";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { PianoStatus } from "~/components/piano-status";
import { Roll } from "~/components/roll";
import { Strip } from "~/components/strip";
import { Button } from "~/components/ui/button";
import { lightsAt, showLights } from "~/music/key-lights";
import type { Music } from "~/music/midi";
import { Playback } from "~/music/playback";
import { useAtPlace, usePlace } from "~/music/use-place";
import type { Piano } from "~/piano/piano";
import { usePiano } from "~/piano/use-piano";
import { clock } from "~/songs/clock";
import type { Song } from "~/songs/song";

const SKIP = 5;

/** Shows a finished song as notes that fall onto a piano, and plays them. */
export function Study({ song, music }: { song: Song; music: Music }) {
  const piano = usePiano();
  const ready = piano.state.status === "ready" ? piano.state.piano : undefined;
  const sounds = useMemo(() => ready && forStudying(ready), [ready]);
  const [playback] = useState(() => new Playback(music, song.seconds, audioClock()));
  const playing = useSyncExternalStore(playback.subscribe, () => playback.playing);
  const second = useAtPlace(playback, Math.floor);
  const keyboard = useRef<HTMLFieldSetElement>(null);
  usePlace(playback, (place) => {
    if (keyboard.current) {
      showLights(keyboard.current, lightsAt(music, place));
    }
  });
  useEffect(() => () => playback.pause(), [playback]);

  function playOrPause() {
    if (playback.playing) {
      playback.pause();
    } else if (sounds) {
      playback.play(sounds.midi);
    }
  }
  const skip = (seconds: number) => playback.jumpTo(playback.place + seconds);
  useShortcuts({
    " ": playOrPause,
    ArrowLeft: () => skip(-SKIP),
    ArrowRight: () => skip(SKIP),
  });

  return (
    <main className="flex h-dvh min-h-112 flex-col">
      <header className="flex items-center gap-4 px-6 py-3">
        <Link
          to="/"
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" />
          Songs
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">
          {song.title}
        </h1>
        <Downloads song={song} />
      </header>
      <div className="flex items-center gap-2.5 px-6 pb-3">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Stop"
          title="Stop"
          onClick={() => {
            playback.pause();
            playback.jumpTo(0);
          }}
        >
          <SquareIcon />
        </Button>
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Back five seconds"
          title="Back five seconds (left arrow)"
          onClick={() => skip(-SKIP)}
          className="relative"
        >
          <RotateCcwIcon className="size-6" />
          <span className="absolute text-[0.55rem] font-bold">{SKIP}</span>
        </Button>
        <Button
          size="icon"
          aria-label={playing ? "Pause" : "Play"}
          title={`${playing ? "Pause" : "Play"} (space bar)`}
          disabled={!sounds}
          onClick={playOrPause}
          className="size-11 rounded-full"
        >
          {playing ? (
            <PauseIcon className="size-5 fill-current" />
          ) : (
            <PlayIcon className="size-5 fill-current" />
          )}
        </Button>
        <p role="timer" className="ml-1 font-medium tabular-nums">
          {clock(second)}
          <span className="font-normal text-muted-foreground"> / {clock(song.seconds)}</span>
        </p>
        <div className="ml-4 flex items-center gap-3 text-sm">
          <PianoStatus {...piano} />
        </div>
      </div>
      <Strip playback={playback} />
      <Roll playback={playback} />
      <PianoKeyboard piano={sounds?.keys} ref={keyboard} />
    </main>
  );
}

/**
 * The piano that plays the song's notes, and the one for the keys that someone clicks. A song has
 * many notes at once, so each of them is softer, and nothing distorts.
 */
function forStudying(piano: Piano) {
  const context = audioClock();
  const net = safetyNet(context);
  net.connect(context.destination);
  const into = (volume: number) => {
    const output = new GainNode(context, { gain: volume });
    output.connect(net);
    return piano.into(output);
  };
  return { midi: into(0.5), keys: into(0.7) };
}

/** Lets keys on the computer's keyboard do something, wherever the last click was. */
function useShortcuts(shortcuts: Record<string, () => void>) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const action = shortcuts[event.key];
    const hasModifier = event.ctrlKey || event.altKey || event.metaKey;
    // In a menu, the arrow keys and the space bar already have a meaning.
    const isInMenu = event.target instanceof Element && event.target.closest("[role=menu]");
    if (!action || hasModifier || isInMenu) {
      return;
    }
    // Otherwise, the space bar would also press the button that was clicked last.
    event.preventDefault();
    if (event.key !== " " || !event.repeat) {
      action();
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
