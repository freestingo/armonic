import { ArrowRightFromLineIcon, ArrowRightToLineIcon, RepeatIcon } from "lucide-react";
import { Hint } from "~/components/hint";
import { Button } from "~/components/ui/button";
import { ButtonGroup } from "~/components/ui/button-group";
import { Toggle } from "~/components/ui/toggle";
import type { Playback } from "~/music/playback";
import { usePassage } from "~/music/use-passage";

/** Marks a passage while the song plays, and repeats it. */
export function PassageButtons({ playback }: { playback: Playback }) {
  const { end, repeats } = usePassage(playback);
  return (
    <ButtonGroup aria-label="Passage">
      <Hint text="The passage begins here">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Passage begins here"
          onClick={() => playback.markBeginning()}
        >
          <ArrowRightFromLineIcon />
        </Button>
      </Hint>
      <Hint text="The passage ends here, and repeats">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Passage ends here"
          onClick={() => playback.markEnd()}
        >
          <ArrowRightToLineIcon />
        </Button>
      </Hint>
      <Hint text={repeats ? "Don't repeat the passage any more" : "Repeat the passage"}>
        <Toggle
          variant="outline"
          size="lg"
          aria-label="Repeat the passage"
          disabled={end === undefined}
          pressed={repeats}
          onPressedChange={(isOn) => playback.repeat(isOn)}
        >
          <RepeatIcon className="group-aria-pressed/toggle:text-primary" />
        </Toggle>
      </Hint>
    </ButtonGroup>
  );
}
