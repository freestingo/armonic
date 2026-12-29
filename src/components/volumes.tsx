import { Volume2Icon, VolumeOffIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { Mixer, Sound } from "~/audio/mixer";
import { Hint } from "~/components/hint";
import { NamedSlider } from "~/components/named-slider";
import { FieldSet } from "~/components/ui/field";
import { Toggle } from "~/components/ui/toggle";
import type { Kind } from "~/songs/song";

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
    <FieldSet aria-label="Volume" className="min-w-0 flex-row phone:flex-col phone:gap-1">
      {SOUNDS[kind].map(([sound, name]) => {
        const { level, isOn } = volumes[sound];
        return (
          <NamedSlider
            key={sound}
            name={(id) => (
              <Hint text={isOn ? "Turn off" : "Turn on"}>
                <Toggle
                  id={id}
                  size="sm"
                  pressed={isOn}
                  onPressedChange={(isOn) => mixer.change(sound, { isOn })}
                  className="justify-start phone:w-36"
                >
                  {isOn ? (
                    <Volume2Icon data-icon="inline-start" />
                  ) : (
                    <VolumeOffIcon data-icon="inline-start" />
                  )}
                  <span className="truncate">{name}</span>
                </Toggle>
              </Hint>
            )}
            value={level}
            range={RANGE}
            onValue={(level) => mixer.change(sound, { level, isOn: true })}
            isOff={!isOn}
          />
        );
      })}
    </FieldSet>
  );
}
