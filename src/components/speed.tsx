import { GaugeIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Hint } from "~/components/hint";
import { NamedSlider } from "~/components/named-slider";
import { Button } from "~/components/ui/button";
import type { Playback } from "~/music/playback";

const RANGE = { min: 25, max: 200, step: 5 };

const usePercent = (playback: Playback) =>
  Math.round(useSyncExternalStore(playback.subscribe, () => playback.speed) * 100);

/** Only says how fast the song is, for the button that opens the slider on a phone. */
export function SpeedNow({ playback }: { playback: Playback }) {
  return (
    <>
      <GaugeIcon data-icon="inline-start" />
      <span className="tabular-nums">{usePercent(playback)}%</span>
    </>
  );
}

/** Makes the song faster or slower. A click on the name goes back to the recording's own speed. */
export function Speed({ playback }: { playback: Playback }) {
  const percent = usePercent(playback);
  return (
    <NamedSlider
      name={(id) => (
        <Hint text="Back to 100%">
          <Button
            id={id}
            variant="ghost"
            size="sm"
            onClick={() => playback.changeSpeed(1)}
            className="justify-start tabular-nums phone:w-36"
          >
            <GaugeIcon data-icon="inline-start" />
            Speed {percent}%
          </Button>
        </Hint>
      )}
      value={percent}
      range={RANGE}
      onValue={(value) => playback.changeSpeed(value / 100)}
    />
  );
}
