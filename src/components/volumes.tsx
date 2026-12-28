import { Volume2Icon, VolumeOffIcon } from "lucide-react";
import { type CSSProperties, useSyncExternalStore } from "react";
import type { Mixer, Sound } from "~/audio/mixer";
import type { Kind } from "~/songs/song";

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
    <fieldset aria-label="Volume" className="flex min-w-0 gap-5">
      {SOUNDS[kind].map(([sound, name]) => {
        const { level, isOn } = volumes[sound];
        const Icon = isOn ? Volume2Icon : VolumeOffIcon;
        return (
          <div
            key={sound}
            data-off={!isOn || undefined}
            className="group/sound min-w-0 flex-1 sm:w-30"
          >
            <button
              type="button"
              aria-pressed={isOn}
              title={isOn ? "Turn off" : "Turn on"}
              onClick={() => mixer.change(sound, { isOn: !isOn })}
              className="flex h-6 max-w-full items-center gap-1.5 rounded-sm text-xs font-medium outline-none group-data-off/sound:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="truncate group-data-off/sound:line-through">{name}</span>
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={level}
              aria-label={`${name} volume`}
              onChange={({ target }) =>
                mixer.change(sound, { level: target.valueAsNumber, isOn: true })
              }
              className="volume"
              style={{ "--level": level / 100 } as CSSProperties}
            />
          </div>
        );
      })}
    </fieldset>
  );
}
