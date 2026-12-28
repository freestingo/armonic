import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, PauseIcon, PlayIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { audioClock } from "~/audio/clock";
import { Mixer } from "~/audio/mixer";
import { type Recorded, Recording, type Trouble } from "~/audio/recording";
import { speakers } from "~/audio/speakers";
import { Downloads } from "~/components/downloads";
import { PassageButtons } from "~/components/passage-buttons";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { PianoStatus } from "~/components/piano-status";
import { Roll } from "~/components/roll";
import { Speed } from "~/components/speed";
import { Strip } from "~/components/strip";
import { Button } from "~/components/ui/button";
import { Volumes } from "~/components/volumes";
import { lightsAt, showLights } from "~/music/key-lights";
import type { Music } from "~/music/midi";
import { Playback } from "~/music/playback";
import { useAtPlace, usePlace } from "~/music/use-place";
import type { Piano } from "~/piano/piano";
import { usePiano } from "~/piano/use-piano";
import { getSong } from "~/server/library.functions";
import { clock } from "~/songs/clock";
import type { Song } from "~/songs/song";
import { useFresh } from "~/songs/use-fresh";

const SKIP = 5;
type Finished = { song: Song; music: Music; recorded: Recorded };

/** Shows a finished song as notes that fall onto a piano, and plays them with its recording. */
export function Study({ song, music, recorded }: Finished) {
  const [{ mixer, recording, playback }] = useState(() => prepare({ song, music, recorded }));
  const piano = usePiano();
  const ready = piano.state.status === "ready" ? piano.state.piano : undefined;
  const sounds = useMemo(() => ready && forStudying(ready, mixer), [ready, mixer]);
  const state = useSyncExternalStore(playback.subscribe, () => playback.state);
  const playing = state !== "paused";
  const second = useAtPlace(playback, Math.floor);
  const keyboard = useRef<HTMLFieldSetElement>(null);
  usePlace(playback, (place) => {
    if (keyboard.current) {
      showLights(keyboard.current, lightsAt(music, place));
    }
  });
  useEffect(() => {
    mixer.open();
    recording.open();
    return () => {
      playback.pause();
      recording.close();
      mixer.close();
    };
  }, [mixer, playback, recording]);

  function playOrPause() {
    if (playback.state !== "paused") {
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
      <Heading opened={song} />
      <div className="flex flex-wrap items-center gap-2.5 px-6 pb-3">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Stop"
          title="Stop"
          onClick={() => playback.stop()}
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
        <div className="flex items-center gap-5 sm:mx-4">
          <Speed playback={playback} />
          <PassageButtons playback={playback} />
        </div>
        <div className="flex flex-1 items-center gap-3 text-sm">
          <PianoStatus {...piano} />
        </div>
        <Volumes mixer={mixer} kind={song.kind} />
      </div>
      <Strip playback={playback} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <Roll playback={playback} />
        {state === "waiting" && <Waiting recording={recording} />}
      </div>
      <PianoKeyboard piano={sounds?.keys} ref={keyboard} />
    </main>
  );
}

/** The song's name and its files. If someone renames it on another device, that shows here too. */
function Heading({ opened }: { opened: Song }) {
  const load = useCallback(async () => (await getSong({ data: opened.id })) ?? opened, [opened]);
  const { value: song } = useFresh(opened, load);
  return (
    <header className="flex items-center gap-4 px-6 py-3">
      <Link
        to="/"
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        Songs
      </Link>
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">{song.title}</h1>
      <Downloads song={song} />
    </header>
  );
}

/** Everything that plays a song, apart from the piano, which all songs share. */
function prepare({ song, music, recorded }: Finished) {
  const context = audioClock();
  const mixer = new Mixer(context, speakers());
  const track = (part: "backing" | "piano", output = mixer.input(part)) => ({
    ...{ address: `/api/songs/${song.id}/${part}`, output },
  });
  const tracks =
    song.kind === "mix"
      ? [track("backing"), track("piano")]
      : [track("piano", mixer.input("original"))];
  const starts = music.notes.map(({ start }) => start);
  const recording = new Recording(context, recorded, tracks, starts);
  const playback = new Playback(music, song.seconds, context, recording);
  return { mixer, recording, playback };
}

/** The piano that plays the song's notes, and the one for the keys that someone clicks. */
function forStudying(piano: Piano, mixer: Mixer) {
  return { midi: piano.into(mixer.input("midi")), keys: piano.into(mixer.keys) };
}

const REASONS: Record<Trouble, string> = {
  connection: "The connection to Armonic is broken. The music waits, and goes on when it's back.",
  folder:
    "The folder with the audio files can't be reached. The music waits, and goes on when it's back.",
  file: "The recording of this song can't be loaded.",
};

/** Says why the music doesn't go on. Mostly, the next piece is there before anyone could read it. */
function Waiting({ recording }: { recording: Recording }) {
  const trouble = useSyncExternalStore(recording.subscribe, recording.trouble);
  return (
    <p
      role="status"
      className="absolute inset-x-6 top-4 mx-auto w-fit animate-in rounded-lg border border-primary bg-popover px-4 py-3 text-popover-foreground shadow-lg fill-mode-backwards delay-500 fade-in"
    >
      {trouble ? REASONS[trouble] : "Loading the recording…"}
    </p>
  );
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
