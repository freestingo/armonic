import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { MusicIcon } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { AddSong } from "~/components/add-song";
import { FolderNotice, LaptopNotice } from "~/components/notices";
import { SongRow } from "~/components/song-row";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { ItemGroup } from "~/components/ui/item";
import { UploadRow } from "~/components/upload-row";
import { libraryQuery } from "~/songs/queries";
import { uploads } from "~/songs/uploads";

/** The list of songs, with everything for adding and deleting them. */
export function Songs() {
  const queryClient = useQueryClient();
  const { songs, folder, laptops } = useSuspenseQuery(libraryQuery).data;
  const running = useSyncExternalStore(uploads.subscribe, uploads.all);
  useEffect(() => {
    uploads.onArrival = () => queryClient.invalidateQueries({ queryKey: libraryQuery.queryKey });
  }, [queryClient]);

  return (
    <section
      aria-labelledby="songs"
      className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3 px-6 phone:gap-2 phone:px-4"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="songs" className="text-lg font-semibold">
          Songs
        </h2>
        <AddSong disabled={folder.status !== "ready"} />
      </div>
      <FolderNotice folder={folder} />
      {songs.some((song) => song.stage !== "done" && !song.problem) && (
        <LaptopNotice laptops={laptops} />
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        {running.length > 0 && (
          <ItemGroup aria-label="Uploads" className="gap-2">
            {running.map((upload) => (
              <UploadRow key={upload.id} upload={upload} />
            ))}
          </ItemGroup>
        )}
        {songs.length === 0 && running.length === 0 ? (
          <NoSongs />
        ) : (
          <ItemGroup aria-label="Songs" className="gap-2">
            {songs.map((song) => (
              <SongRow key={song.id} song={song} laptops={laptops} />
            ))}
          </ItemGroup>
        )}
      </div>
    </section>
  );
}

function NoSongs() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <MusicIcon />
        </EmptyMedia>
        <EmptyTitle>No songs yet</EmptyTitle>
        <EmptyDescription>Add a recording with a piano in it.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
