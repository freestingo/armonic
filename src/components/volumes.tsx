import { Volume2Icon, VolumeOffIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { Mixer, Sound } from "~/audio/mixer";
import type { Kind } from "~/songs/song";
import { Slider } from "./slider";

const RANGE = { min: 0, max: 100, step: 1 };
/** What there is to hear in a song. In a mix, the first two together are the original. */
const SOUNDS: Record<Kind, [Sound, string][]> = {
  mix: [
    ["backing", "Backing track"],
    ["piano", "Isolated piano"],
    ["midi", "MIDI piano"],
  ],
  solo: [
    ["original", "Original"],
    ["midi", "MIDI piano"],
  ],
};

/** A slider for each sound. A click on its name turns it off, and on again at the same volume. */
export function Volumes({ mixer, kind }: { mixer: Mixer; kind: Kind }) {
  const volumes = useSyncExternalStore(mixer.subscribe, mixer.volumes);
  return (
    <fieldset aria-label="Volume" className="flex min-w-0 gap-5 phone:flex-col phone:gap-0">
      {SOUNDS[kind].map(([sound, name]) => {
        const { level, isOn } = volumes[sound];
        const Icon = isOn ? Volume2Icon : VolumeOffIcon;
        return (
          <Slider
            key={sound}
            label={`${name} volume`}
            value={level}
            range={RANGE}
            onValue={(level) => mixer.change(sound, { level, isOn: true })}
            isOff={!isOn}
            aria-pressed={isOn}
            title={isOn ? "Turn off" : "Turn on"}
            onClick={() => mixer.change(sound, { isOn: !isOn })}
          >
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate group-data-off/slider:line-through">{name}</span>
          </Slider>
        );
      })}
    </fieldset>
  );
}
