import { useEffect, useRef, useState } from "react";
import { audioClock, whenSilenced } from "~/audio/clock";
import { Button } from "~/components/ui/button";
import type { Song } from "~/songs/song";

/** What can be heard of a song, and the file for it. */
const RECORDINGS = {
  original: "Original",
  backing: "Backing track",
  piano: "Piano",
} as const;
type Recording = keyof typeof RECORDINGS;

const address = (song: Song, recording: Recording) => `/api/songs/${song.id}/${recording}`;

/**
 * Plays the original, the backing track or the isolated piano, one at a time. Changing between
 * them goes on at the same moment of the song, so that they can be compared.
 */
export function Player({ song }: { song: Song }) {
  const element = useRef<HTMLAudioElement>(null);
  const source = useRef<MediaElementAudioSourceNode>(undefined);
  const [recording, setRecording] = useState<Recording>("original");
  const available = (Object.keys(RECORDINGS) as Recording[]).filter(
    (name) => name === "original" || (song.kind === "mix" && song.stage !== "separate"),
  );

  useEffect(() => {
    if (!element.current) {
      return;
    }
    // This only works once for each element, and React does everything twice during development.
    source.current ??= audioClock().createMediaElementSource(element.current);
    const sound = source.current;
    sound.connect(sound.context.destination);
    const leave = whenSilenced(() => element.current?.pause());
    return () => {
      leave();
      sound.disconnect();
    };
  }, []);

  function change(next: Recording) {
    const audio = element.current;
    if (!audio || next === recording) {
      return;
    }
    const [time, playing] = [audio.currentTime, !audio.paused];
    audio.src = address(song, next);
    audio.currentTime = time;
    if (playing) {
      void audio.play();
    }
    setRecording(next);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <fieldset className="flex gap-1" aria-label="What to listen to">
        {available.map((name) => (
          <Button
            key={name}
            size="sm"
            variant={name === recording ? "default" : "outline"}
            aria-pressed={name === recording}
            onClick={() => change(name)}
          >
            {RECORDINGS[name]}
          </Button>
        ))}
      </fieldset>
      {/* biome-ignore lint/a11y/useMediaCaption: there are no words to show */}
      <audio ref={element} controls preload="none" src={address(song, "original")} />
    </div>
  );
}
