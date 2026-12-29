import { PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { audioClock, whenSilenced } from "~/audio/clock";
import { Button } from "~/components/ui/button";
import { FieldError } from "~/components/ui/field";
import { Slider } from "~/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { clock } from "~/songs/clock";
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
  const label = useId();
  const element = useRef<HTMLAudioElement>(null);
  const source = useRef<MediaElementAudioSourceNode>(undefined);
  const [recording, setRecording] = useState<Recording>("original");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBroken, setIsBroken] = useState(false);
  const [place, setPlace] = useState(0);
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

  function play(audio: HTMLAudioElement) {
    setIsBroken(false);
    // If it doesn't work, the element says so itself.
    audio.play().catch(() => {});
  }

  function playOrPause() {
    const audio = element.current;
    if (audio && isPlaying) {
      audio.pause();
    } else if (audio) {
      if (audio.error) {
        audio.load();
      }
      play(audio);
    }
  }

  function jumpTo(next: number) {
    if (element.current) {
      element.current.currentTime = next;
      setPlace(next);
    }
  }

  function change(next: Recording) {
    const audio = element.current;
    if (audio) {
      audio.src = address(song, next);
      audio.currentTime = place;
      if (isPlaying) {
        play(audio);
      }
      setRecording(next);
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
      {/* biome-ignore lint/a11y/useMediaCaption: there are no words to show */}
      <audio
        ref={element}
        preload="none"
        src={address(song, "original")}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={({ currentTarget }) => setPlace(currentTarget.currentTime)}
        onError={() => {
          setIsPlaying(false);
          setIsBroken(true);
        }}
      />
      <div className="flex min-w-60 flex-1 items-center gap-3">
        <Button
          variant="outline"
          size="icon"
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={playOrPause}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </Button>
        <span id={label} className="sr-only">
          Place in the recording
        </span>
        <Slider
          aria-labelledby={label}
          value={[place]}
          max={song.seconds}
          onValueChange={(next) => jumpTo([next].flat()[0] ?? 0)}
        />
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {clock(place)} / {clock(song.seconds)}
        </span>
      </div>
      {available.length > 1 && (
        <ToggleGroup
          aria-label="What to listen to"
          variant="outline"
          size="sm"
          spacing={0}
          value={[recording]}
          onValueChange={([pressed]) => {
            // One of them always stays on.
            const next = available.find((name) => name === pressed);
            if (next) {
              change(next);
            }
          }}
        >
          {available.map((name) => (
            <ToggleGroupItem key={name} value={name}>
              {RECORDINGS[name]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {isBroken && <FieldError>This recording can't be played at the moment.</FieldError>}
    </div>
  );
}
