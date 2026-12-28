import { DownloadIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import type { Song } from "~/songs/song";

/** Solo piano has no backing track, and its piano is the original. */
const FILES = {
  mix: { backing: "Backing track", piano: "Isolated piano", midi: "MIDI file" },
  solo: { midi: "MIDI file" },
};

/** A menu with everything that Armonic has made from a song. */
export function Downloads({ song }: { song: Song }) {
  // Browsers may keep a file forever, together with its name. So a new name needs a new address.
  const save = new URLSearchParams({ save: song.title });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className="phone:w-11 phone:gap-0 phone:px-0 phone:has-data-[icon=inline-start]:pl-0"
          />
        }
      >
        <DownloadIcon data-icon="inline-start" />
        <span className="phone:sr-only">Download</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="phone:w-44">
        <DropdownMenuGroup>
          {Object.entries(FILES[song.kind]).map(([what, label]) => (
            <DropdownMenuItem
              key={what}
              render={<a href={`/api/songs/${song.id}/${what}?${save}`} download />}
            >
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
