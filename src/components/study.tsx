import { Link } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
  Volume2Icon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { audioClock, whenSilenced } from "~/audio/clock";
import { Mixer } from "~/audio/mixer";
import { type Recorded, Recording, sparingSupply, type Trouble } from "~/audio/recording";
import { speakers } from "~/audio/speakers";
import { Downloads } from "~/components/downloads";
import { Panel } from "~/components/panel";
import { PassageButtons } from "~/components/passage-buttons";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { PianoStatus } from "~/components/piano-status";
import { Roll } from "~/components/roll";
import { Speed, SpeedNow } from "~/components/speed";
import { Strip } from "~/components/strip";
import { Button } from "~/components/ui/button";
import { Volumes } from "~/components/volumes";
import { isHandheld } from "~/handheld";
import { bookmarkIn, forget, remember } from "~/music/bookmark";
import { lightsAt, showLights } from "~/music/key-lights";
import type { Music } from "~/music/midi";
import { Playback } from "~/music/playback";
import { useAtPlace, usePlace } from "~/music/use-place";
import { partWith, WHOLE } from "~/piano/part";
import type { Piano } from "~/piano/piano";
import { usePart } from "~/piano/use-part";
import { usePiano } from "~/piano/use-piano";
import { keepScreenOn } from "~/screen-lock";
import { getSong } from "~/server/library.functions";
import { clock } from "~/songs/clock";
import type { Song } from "~/songs/song";
import { useFresh } from "~/songs/use-fresh";
import { usePhone } from "~/use-phone";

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
  const phone = usePhone();
  const frame = useRef<HTMLElement>(null);
  // A phone has no space for the whole keyboard, so it begins with the keys that the song uses.
  const part = useMemo(
    () => (phone ? partWith(music.notes.map(({ key }) => key)) : WHOLE),
    [phone, music],
  );
  const grip = usePart(frame, part);
  const keyboard = useRef<HTMLFieldSetElement>(null);
  usePlace(playback, (place) => {
    if (keyboard.current) {
      showLights(keyboard.current, lightsAt(music, place));
    }
  });
  useEffect(() => {
    mixer.open();
    recording.open();
    const leave = whenSilenced(() => playback.pause());
    return () => {
      leave();
      playback.pause();
      recording.close();
      mixer.close();
    };
  }, [mixer, playback, recording]);
  useEffect(() => (playing ? keepScreenOn() : undefined), [playing]);
  useEffect(() => {
    const save = () => remember(song.id, playback.bookmark);
    save();
    const leave = playback.subscribe(save);
    // If a phone runs out of memory while the song plays, it closes the page without a warning.
    const timer = setInterval(() => playback.state === "playing" && save(), 1000);
    return () => {
      leave();
      clearInterval(timer);
      forget();
    };
  }, [playback, song.id]);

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

  const heading = <Heading opened={song} />;
  const speed = <Speed playback={playback} />;
  const passage = <PassageButtons playback={playback} />;
  const volumes = <Volumes mixer={mixer} kind={song.kind} />;
  const buttons = (
    <>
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
      <p role="timer" className="ml-1 font-medium tabular-nums phone:mr-1 phone:text-sm">
        {clock(second)}
        <span className="font-normal text-muted-foreground"> / {clock(song.seconds)}</span>
      </p>
    </>
  );

  return (
    <main ref={frame} className="flex h-dvh min-h-112 flex-col phone:min-h-0">
      {phone ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 px-2 py-0.5">
          {heading}
          {buttons}
          {/* Upright, the rest gets a line of its own. */}
          <span className="basis-full landscape:hidden" />
          <Panel label="Speed" sign={<SpeedNow playback={playback} />}>
            {speed}
          </Panel>
          {passage}
          <Panel label="Volumes" sign={<Volume2Icon />}>
            {volumes}
          </Panel>
        </div>
      ) : (
        <>
          {heading}
          <div className="flex flex-wrap items-center gap-2.5 px-6 pb-3">
            {buttons}
            <div className="flex items-center gap-5 sm:mx-4">
              {speed}
              {passage}
            </div>
            <div className="flex flex-1 items-center gap-3 text-sm">
              <PianoStatus {...piano} />
            </div>
            {volumes}
          </div>
        </>
      )}
      <Strip playback={playback} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <Roll playback={playback} onTap={playOrPause} grip={grip} />
        {phone && (
          <div className="absolute inset-x-2 top-2 mx-auto flex w-fit items-center gap-3 rounded-lg bg-popover px-3 py-1 text-sm shadow-lg empty:hidden">
            <PianoStatus {...piano} />
          </div>
        )}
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
    // On a phone, its parts are in one line with the buttons. Upright, they fill the first line.
    <header className="flex items-center gap-4 px-6 py-3 phone:contents">
      <Link
        to="/"
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground phone:size-11 phone:justify-center"
      >
        <ArrowLeftIcon className="size-4 phone:size-5" />
        <span className="phone:sr-only">Songs</span>
      </Link>
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight phone:text-base phone:portrait:basis-[calc(100%-6.5rem)]">
        {song.title}
      </h1>
      <div className="phone:landscape:order-last">
        <Downloads song={song} />
      </div>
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
  const supply = isHandheld() ? sparingSupply(recorded) : undefined;
  const recording = new Recording(context, recorded, tracks, starts, supply);
  const bookmark = bookmarkIn(song.id);
  const playback = new Playback(music, song.seconds, context, recording, bookmark);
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

const subscribeToClock = (listener: () => void) => {
  const clock = audioClock();
  clock.addEventListener("statechange", listener);
  return () => clock.removeEventListener("statechange", listener);
};

const NO_SOUND =
  "This device doesn't play any sound at the moment, maybe because of a call. The music waits, and goes on when that's over.";

/** Says why the music doesn't go on. Mostly, that's over before anyone could read it. */
function Waiting({ recording }: { recording: Recording }) {
  const trouble = useSyncExternalStore(recording.subscribe, recording.trouble);
  const isAwake = useSyncExternalStore(subscribeToClock, () => audioClock().state === "running");
  return (
    <p
      role="status"
      className="absolute inset-x-6 top-4 mx-auto w-fit animate-in rounded-lg border border-primary bg-popover px-4 py-3 text-popover-foreground shadow-lg fill-mode-backwards delay-500 fade-in"
    >
      {isAwake ? (trouble ? REASONS[trouble] : "Loading the recording…") : NO_SOUND}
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
