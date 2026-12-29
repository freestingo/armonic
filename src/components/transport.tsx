import { PauseIcon, PlayIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Hint } from "~/components/hint";
import { Button } from "~/components/ui/button";
import type { Playback } from "~/music/playback";
import { useAtPlace } from "~/music/use-place";
import { clock } from "~/songs/clock";

/** One jump takes this many seconds. */
export const SKIP = 5;

type Props = {
  playback: Playback;
  /** Whether the piano is there, so that the song can begin. */
  isReady: boolean;
  onPlayOrPause: () => void;
  onBack: () => void;
};

/** The buttons that every music player has, and where the song is now. */
export function Transport({ playback, isReady, onPlayOrPause, onBack }: Props) {
  const second = useAtPlace(playback, Math.floor);
  const isPlaying = useSyncExternalStore(playback.subscribe, () => playback.state !== "paused");
  return (
    <>
      <Hint text="Stop">
        <Button variant="outline" size="icon-lg" aria-label="Stop" onClick={() => playback.stop()}>
          <SquareIcon />
        </Button>
      </Hint>
      <Hint text="Back five seconds" shortcut="←">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Back five seconds"
          onClick={onBack}
          className="relative"
        >
          <RotateCcwIcon className="size-6" />
          <span className="absolute text-[0.55rem] font-bold">{SKIP}</span>
        </Button>
      </Hint>
      <Hint text={isPlaying ? "Pause" : "Play"} shortcut="Space">
        <Button
          size="icon"
          aria-label={isPlaying ? "Pause" : "Play"}
          disabled={!isReady}
          onClick={onPlayOrPause}
          className="size-11 rounded-full"
        >
          {isPlaying ? (
            <PauseIcon className="size-5 fill-current" />
          ) : (
            <PlayIcon className="size-5 fill-current" />
          )}
        </Button>
      </Hint>
      <p role="timer" className="ml-1 font-medium tabular-nums phone:mr-1 phone:text-sm">
        {clock(second)}
        <span className="font-normal text-muted-foreground"> / {clock(playback.seconds)}</span>
      </p>
    </>
  );
}
