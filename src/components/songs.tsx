import { ClientOnly, Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AddSong } from "~/components/add-song";
import { DeleteSong } from "~/components/delete-song";
import { Notice } from "~/components/notice";
import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import type { FolderState } from "~/server/audio-folder";
import { clock } from "~/songs/clock";
import type { Song } from "~/songs/song";
import { type Upload, uploads } from "~/songs/uploads";

type Library = { songs: Song[]; folder: FolderState };

/** The list of songs, with everything for adding and deleting them. */
export function Songs({ songs, folder }: Library) {
  const router = useRouter();
  const refresh = useCallback(() => router.invalidate({ sync: true }), [router]);
  const running = useSyncExternalStore(uploads.subscribe, uploads.all, uploads.all);
  useEffect(() => {
    uploads.onArrival = refresh;
  }, [refresh]);

  return (
    <section
      aria-labelledby="songs"
      className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3 px-6"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="songs" className="text-lg font-semibold">
          Songs
        </h2>
        <AddSong disabled={folder.status !== "ready"} />
      </div>
      <FolderNotice folder={folder} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {running.length > 0 && (
          <ul aria-label="Uploads" className="divide-y border-b">
            {running.map((upload) => (
              <UploadRow key={upload.id} upload={upload} />
            ))}
          </ul>
        )}
        {songs.length === 0 && running.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">
            No songs yet. Add a recording with a piano in it.
          </p>
        ) : (
          <ul aria-label="Songs" className="divide-y">
            {songs.map((song) => (
              <SongRow key={song.id} song={song} onDeleted={refresh} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function SongRow({ song, onDeleted }: { song: Song; onDeleted: () => Promise<void> }) {
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{song.title}</p>
        <p className="text-sm text-muted-foreground">
          {song.kind === "mix" ? "Mix" : "Solo piano"} · {clock(song.seconds)} · Added
          {song.addedBy && ` by ${song.addedBy}`}
          {/* The server may be in another time zone. */}
          <ClientOnly> on {moment(song.addedAt)}</ClientOnly>
        </p>
      </div>
      <DeleteSong song={song} onDeleted={onDeleted} />
    </li>
  );
}

function UploadRow({ upload: { id, title, share, problem } }: { upload: Upload }) {
  const percent = Math.floor(share * 100);
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="truncate font-medium">{title}</p>
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Progress value={percent} aria-label={`Uploading ${title}`} className="flex-1" />
            <span className="w-28 text-right tabular-nums">
              {percent < 100 ? `${percent}% uploaded` : "Almost done…"}
            </span>
          </div>
        )}
      </div>
      {problem && (
        <Button variant="outline" onClick={() => uploads.tryAgain(id)}>
          Try again
        </Button>
      )}
      <Button variant="ghost" onClick={() => uploads.remove(id)}>
        {problem ? "Remove" : "Cancel"}
      </Button>
    </li>
  );
}

/** Why no songs can be added at the moment. */
function FolderNotice({ folder }: { folder: FolderState }) {
  switch (folder.status) {
    case "ready":
      return null;
    case "not allowed":
      return (
        <Notice label="Audio files">
          Armonic doesn't know yet where it may keep audio files.{" "}
          <a
            href="https://github.com/freestingo/armonic/blob/main/docs/install.md#the-folder-for-the-audio-files"
            className="underline underline-offset-4"
          >
            The installation guide
          </a>{" "}
          explains the missing step.
        </Notice>
      );
    case "not chosen":
      return (
        <Notice label="Audio files">
          Where should Armonic keep the audio files?{" "}
          <Link to="/settings" className="underline underline-offset-4">
            Choose a folder
          </Link>{" "}
          before you add the first song.
        </Notice>
      );
    case "unreachable":
      return (
        <Notice label="Audio files">
          The folder with the audio files can't be reached: {folder.path}. You can add songs again
          when it's back.
        </Notice>
      );
  }
}

/** Such as "25 December at 10:12", with the year if it isn't this one. */
function moment(time: Date): string {
  const thisYear = time.getFullYear() === new Date().getFullYear();
  return time.toLocaleString("en-GB", {
    ...{ day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
    year: thisYear ? undefined : "numeric",
  });
}
