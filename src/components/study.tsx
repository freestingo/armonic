import { Volume2Icon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { audioClock, whenSilenced } from "~/audio/clock";
import { Mixer } from "~/audio/mixer";
import { type Recorded, Recording, sparingSupply } from "~/audio/recording";
import { speakers } from "~/audio/speakers";
import { Heading } from "~/components/heading";
import { Panel } from "~/components/panel";
import { PassageButtons } from "~/components/passage-buttons";
import { PianoKeyboard } from "~/components/piano-keyboard";
import { PianoStatus } from "~/components/piano-status";
import { Roll } from "~/components/roll";
import { Speed, SpeedNow } from "~/components/speed";
import { Strip } from "~/components/strip";
import { SKIP, Transport } from "~/components/transport";
import { Item } from "~/components/ui/item";
import { Volumes } from "~/components/volumes";
import { Waiting } from "~/components/waiting";
import { isHandheld } from "~/handheld";
import { bookmarkIn, forget, remember } from "~/music/bookmark";
import { lightsAt, showLights } from "~/music/key-lights";
import type { Music } from "~/music/midi";
import { Playback } from "~/music/playback";
import { usePlace } from "~/music/use-place";
import { partWith, WHOLE } from "~/piano/part";
import type { Piano } from "~/piano/piano";
import { usePart } from "~/piano/use-part";
import { usePiano } from "~/piano/use-piano";
import { keepScreenOn } from "~/screen-lock";
import type { Song } from "~/songs/song";
import { usePhone } from "~/use-phone";
import { useShortcuts } from "~/use-shortcuts";

type Finished = { song: Song; music: Music; recorded: Recorded };

/** Shows a finished song as notes that fall onto a piano, and plays them with its recording. */
export function Study({ song, music, recorded }: Finished) {
  const [{ mixer, recording, playback }] = useState(() => prepare({ song, music, recorded }));
  const piano = usePiano();
  const ready = piano.state.status === "ready" ? piano.state.piano : undefined;
  const sounds = useMemo(() => ready && forStudying(ready, mixer), [ready, mixer]);
  const state = useSyncExternalStore(playback.subscribe, () => playback.state);
  const playing = state !== "paused";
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
  const transport = (
    <Transport
      playback={playback}
      isReady={sounds !== undefined}
      onPlayOrPause={playOrPause}
      onBack={() => skip(-SKIP)}
    />
  );
  const speed = <Speed playback={playback} />;
  const passage = <PassageButtons playback={playback} />;
  const volumes = <Volumes mixer={mixer} kind={song.kind} />;

  return (
    <main ref={frame} className="flex h-dvh min-h-112 flex-col phone:min-h-0">
      {phone ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 px-2 py-0.5">
          {heading}
          {transport}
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
            {transport}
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
        {phone && ready === undefined && (
          <Item
            variant="outline"
            size="xs"
            className="absolute inset-x-2 top-2 mx-auto w-fit bg-popover shadow-lg"
          >
            <PianoStatus {...piano} />
          </Item>
        )}
        {state === "waiting" && <Waiting recording={recording} />}
      </div>
      <PianoKeyboard piano={sounds?.keys} ref={keyboard} />
    </main>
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
