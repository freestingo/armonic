import { useQuery } from "@tanstack/react-query";
import { BackToSongs } from "~/components/back-to-songs";
import { Downloads } from "~/components/downloads";
import { songQuery } from "~/songs/queries";
import type { Song } from "~/songs/song";

/** The song's name and its files. If someone renames it on another device, that shows here too. */
export function Heading({ opened }: { opened: Song }) {
  // If someone deletes it, it can still be heard here, under the name that it had.
  const song = useQuery(songQuery(opened.id)).data ?? opened;
  return (
    // On a phone, its parts are in one line with the buttons. Upright, they fill the first line.
    <header className="flex items-center gap-2 py-3 pr-6 pl-4 phone:contents">
      <BackToSongs />
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight phone:text-base phone:portrait:basis-[calc(100%-6.5rem)]">
        {song.title}
      </h1>
      <div className="phone:landscape:order-last">
        <Downloads song={song} />
      </div>
    </header>
  );
}
