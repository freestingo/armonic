import { ArrowRightFromLineIcon, ArrowRightToLineIcon, RepeatIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "~/components/ui/button";
import type { Playback } from "~/music/playback";

/** What's marked in a song, and whether it repeats. */
export function usePassage(playback: Playback) {
  const marks = useSyncExternalStore(playback.subscribe, () => playback.marks);
  const repeats = useSyncExternalStore(playback.subscribe, () => playback.repeats);
  return { ...marks, repeats };
}

/** Marks a passage while the song plays, and repeats it. */
export function PassageButtons({ playback }: { playback: Playback }) {
  const { end, repeats } = usePassage(playback);
  return (
    <fieldset aria-label="Passage" className="flex gap-1.5">
      <Button
        variant="outline"
        size="icon-lg"
        aria-label="Passage begins here"
        title="The passage begins here"
        onClick={() => playback.markBeginning()}
      >
        <ArrowRightFromLineIcon />
      </Button>
      <Button
        variant="outline"
        size="icon-lg"
        aria-label="Passage ends here"
        title="The passage ends here, and repeats"
        onClick={() => playback.markEnd()}
      >
        <ArrowRightToLineIcon />
      </Button>
      <Button
        variant={repeats ? "default" : "outline"}
        size="icon-lg"
        aria-label="Repeat the passage"
        aria-pressed={repeats}
        title={repeats ? "Don't repeat the passage any more" : "Repeat the passage"}
        disabled={end === undefined}
        onClick={() => playback.repeat(!repeats)}
      >
        <RepeatIcon />
      </Button>
    </fieldset>
  );
}
