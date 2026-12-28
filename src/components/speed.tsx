import { GaugeIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { Playback } from "~/music/playback";
import { Slider } from "./slider";

const RANGE = { min: 25, max: 200, step: 5 };

const usePercent = (playback: Playback) =>
  Math.round(useSyncExternalStore(playback.subscribe, () => playback.speed) * 100);

/** Only says how fast the song is, for the button that opens the slider on a phone. */
export function SpeedNow({ playback }: { playback: Playback }) {
  return (
    <>
      <GaugeIcon />
      <span className="tabular-nums">{usePercent(playback)}%</span>
    </>
  );
}

/** Makes the song faster or slower. A click on the name goes back to the recording's own speed. */
export function Speed({ playback }: { playback: Playback }) {
  const percent = usePercent(playback);
  return (
    <Slider
      label="Speed"
      value={percent}
      range={RANGE}
      onValue={(value) => playback.changeSpeed(value / 100)}
      title="Back to 100%"
      onClick={() => playback.changeSpeed(1)}
    >
      <GaugeIcon className="size-3.5 shrink-0" />
      <span className="tabular-nums">Speed {percent}%</span>
    </Slider>
  );
}
